using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace GkbsLocal
{
    internal static class Program
    {
        private static string rootDir;
        private static string appDir;
        private static string dataDir;
        private static string backupDir;
        private static string statePath;
        private static string infoPath;
        private static string logPath;
        private static int port = 51888;
        private static TcpListener listener;
        private static volatile bool running = true;
        private static readonly object fileLock = new object();
        private static Mutex appMutex;
        private static bool createdNew;

        [STAThread]
        private static int Main(string[] args)
        {
            try
            {
                rootDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
                appDir = Path.Combine(rootDir, "app");
                dataDir = Path.Combine(rootDir, "data");
                backupDir = Path.Combine(dataDir, "backups");
                statePath = Path.Combine(dataDir, "progress.json");
                infoPath = Path.Combine(dataDir, "server-info.json");
                logPath = Path.Combine(dataDir, "server.log");
                Directory.CreateDirectory(dataDir);
                Directory.CreateDirectory(backupDir);

                bool noBrowser = false;
                for (int i = 0; i < args.Length; i++)
                {
                    if (string.Equals(args[i], "--no-browser", StringComparison.OrdinalIgnoreCase)) noBrowser = true;
                }

                bool created;
                appMutex = new Mutex(true, "GKBS_Local_Server_Mutex_v1", out created);
                createdNew = created;
                if (!created)
                {
                    int existing = FindRunningPort();
                    if (existing > 0)
                    {
                        if (!noBrowser) OpenBrowser(existing);
                    }
                    else
                    {
                        if (!noBrowser) OpenBrowser(51888);
                    }
                    return 0;
                }

                int startPort = 51888;
                for (int p = startPort; p <= 51897; p++)
                {
                    try
                    {
                        TcpListener test = new TcpListener(IPAddress.Loopback, p);
                        test.Start();
                        listener = test;
                        port = p;
                        break;
                    }
                    catch (SocketException)
                    {
                    }
                }
                if (listener == null)
                {
                    Log("Could not bind any local port.");
                    MessageBox.Show("无法在 51888-51897 之间启动本地服务，请检查是否有其他程序占用端口。", "高考背记站", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    return 1;
                }

                running = true;
                WriteInfo();
                Log("Server starting on port " + port + " root=" + rootDir);

                Thread acceptThread = new Thread(AcceptLoop);
                acceptThread.IsBackground = true;
                acceptThread.Start();

                if (!noBrowser) OpenBrowser(port);
                while (running)
                {
                    Thread.Sleep(250);
                }
                try { listener.Stop(); } catch (Exception) { }
                try { File.Delete(infoPath); } catch (Exception) { }
                Log("Server stopped.");
                return 0;
            }
            catch (Exception ex)
            {
                Log("FATAL " + ex.ToString());
                try
                {
                    MessageBox.Show("启动失败：" + ex.Message + "\r\n日志：" + logPath, "高考背记站", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                catch (Exception) { }
                return 1;
            }
        }

        private static void AcceptLoop()
        {
            while (running)
            {
                try
                {
                    TcpClient client = listener.AcceptTcpClient();
                    ThreadPool.QueueUserWorkItem(HandleClient, client);
                }
                catch (Exception ex)
                {
                    if (running)
                    {
                        Log("Accept error: " + ex.Message);
                        Thread.Sleep(40);
                    }
                }
            }
        }

        private static void HandleClient(object state)
        {
            TcpClient client = (TcpClient)state;
            try
            {
                using (client)
                {
                    client.ReceiveTimeout = 10000;
                    client.SendTimeout = 15000;
                    NetworkStream stream = client.GetStream();

                    string headerText;
                    if (!ReadHeaders(stream, out headerText))
                    {
                        return;
                    }

                    string[] lines = headerText.Split(new string[] { "\r\n" }, StringSplitOptions.None);
                    if (lines.Length == 0) return;
                    string[] first = lines[0].Split(' ');
                    if (first.Length < 2) return;
                    string method = first[0].ToUpperInvariant();
                    string target = first[1];
                    string path = target;
                    int qIndex = target.IndexOf('?');
                    if (qIndex >= 0) path = target.Substring(0, qIndex);

                    int contentLength = 0;
                    for (int i = 1; i < lines.Length; i++)
                    {
                        int colon = lines[i].IndexOf(':');
                        if (colon > 0)
                        {
                            string name = lines[i].Substring(0, colon).Trim();
                            if (string.Equals(name, "Content-Length", StringComparison.OrdinalIgnoreCase))
                            {
                                int.TryParse(lines[i].Substring(colon + 1).Trim(), out contentLength);
                            }
                        }
                    }
                    if (contentLength < 0) contentLength = 0;
                    if (contentLength > 24 * 1024 * 1024)
                    {
                        SendJson(stream, 413, "{\"ok\":false,\"error\":\"payload too large\"}");
                        return;
                    }

                    byte[] body = new byte[contentLength];
                    int read = 0;
                    while (read < contentLength)
                    {
                        int n = stream.Read(body, read, contentLength - read);
                        if (n <= 0) break;
                        read += n;
                    }
                    string bodyText = read > 0 ? Encoding.UTF8.GetString(body, 0, read) : "";

                    if (string.Equals(path, "/api/ping", StringComparison.OrdinalIgnoreCase))
                    {
                        SendJson(stream, 200, "{\"ok\":true,\"app\":\"gkbs\",\"port\":" + port + ",\"version\":\"1.0.0\"}");
                        return;
                    }
                    if (string.Equals(path, "/api/state", StringComparison.OrdinalIgnoreCase))
                    {
                        if (method == "GET")
                        {
                            byte[] stateBytes = ReadStateBytes();
                            SendBytes(stream, 200, "OK", stateBytes, "application/json; charset=utf-8", "");
                        }
                        else if (method == "POST")
                        {
                            SaveState(bodyText);
                            SendJson(stream, 200, "{\"ok\":true,\"savedAt\":\"" + DateTime.Now.ToString("yyyy-MM-ddTHH:mm:ss") + "\"}");
                        }
                        else
                        {
                            SendJson(stream, 405, "{\"ok\":false,\"error\":\"method not allowed\"}");
                        }
                        return;
                    }
                    if (string.Equals(path, "/api/export", StringComparison.OrdinalIgnoreCase) && method == "GET")
                    {
                        byte[] stateBytes = ReadStateBytes();
                        string fileName = "gkbs-progress-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".json";
                        SendBytes(stream, 200, "OK", stateBytes, "application/json; charset=utf-8",
                            "Content-Disposition: attachment; filename=\"" + fileName + "\"\r\n");
                        return;
                    }
                    if (string.Equals(path, "/api/import", StringComparison.OrdinalIgnoreCase) && method == "POST")
                    {
                        SaveState(bodyText);
                        SendJson(stream, 200, "{\"ok\":true}");
                        return;
                    }
                    if (string.Equals(path, "/api/backup", StringComparison.OrdinalIgnoreCase) && method == "POST")
                    {
                        string file = Path.Combine(backupDir, "progress-manual-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".json");
                        lock (fileLock)
                        {
                            if (File.Exists(statePath)) File.Copy(statePath, file, true);
                            else File.WriteAllText(file, "{}", new UTF8Encoding(false));
                        }
                        string payload = "{\"ok\":true,\"path\":" + JsonString(file) + "}";
                        SendJson(stream, 200, payload);
                        return;
                    }
                    if (string.Equals(path, "/api/open-folder", StringComparison.OrdinalIgnoreCase) && method == "POST")
                    {
                        try
                        {
                            ProcessStartInfo psi = new ProcessStartInfo("explorer.exe", dataDir);
                            psi.UseShellExecute = true;
                            Process.Start(psi);
                            SendJson(stream, 200, "{\"ok\":true}");
                        }
                        catch (Exception ex)
                        {
                            SendJson(stream, 500, "{\"ok\":false,\"error\":" + JsonString(ex.Message) + "}");
                        }
                        return;
                    }
                    if (string.Equals(path, "/api/shutdown", StringComparison.OrdinalIgnoreCase) && method == "POST")
                    {
                        SendJson(stream, 200, "{\"ok\":true}");
                        Thread exitThread = new Thread(new ThreadStart(delegate
                        {
                            Thread.Sleep(250);
                            running = false;
                            try { if (listener != null) listener.Stop(); } catch (Exception) { }
                            try { File.Delete(infoPath); } catch (Exception) { }
                            Environment.Exit(0);
                        }));
                        exitThread.IsBackground = true;
                        exitThread.Start();
                        return;
                    }

                    if (method == "GET")
                    {
                        ServeStatic(stream, path);
                    }
                    else
                    {
                        SendJson(stream, 404, "{\"ok\":false,\"error\":\"not found\"}");
                    }
                }
            }
            catch (Exception ex)
            {
                Log("Client error: " + ex.Message);
            }
        }

        private static bool ReadHeaders(NetworkStream stream, out string headerText)
        {
            headerText = "";
            byte[] buffer = new byte[32768];
            int len = 0;
            while (len < buffer.Length)
            {
                int b = stream.ReadByte();
                if (b < 0) return false;
                buffer[len] = (byte)b;
                len++;
                if (len >= 4 && buffer[len - 4] == 13 && buffer[len - 3] == 10 && buffer[len - 2] == 13 && buffer[len - 1] == 10)
                {
                    headerText = Encoding.ASCII.GetString(buffer, 0, len);
                    return true;
                }
            }
            return false;
        }

        private static void ServeStatic(NetworkStream stream, string rawPath)
        {
            string path;
            try { path = Uri.UnescapeDataString(rawPath); }
            catch (Exception) { path = rawPath; }
            if (string.IsNullOrEmpty(path) || path == "/")
            {
                path = "/index.html";
            }
            string rel = path.TrimStart('/');
            string full = Path.GetFullPath(Path.Combine(appDir, rel.Replace('/', Path.DirectorySeparatorChar)));
            string appRoot = Path.GetFullPath(appDir);
            if (!full.StartsWith(appRoot + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            {
                SendJson(stream, 403, "{\"ok\":false,\"error\":\"forbidden\"}");
                return;
            }
            if (!File.Exists(full))
            {
                SendHtml(stream, 404, "Not found", "<h1>404</h1><p>没有找到这个文件。</p>");
                return;
            }
            try
            {
                byte[] bytes = File.ReadAllBytes(full);
                SendBytes(stream, 200, "OK", bytes, MimeType(full), "");
            }
            catch (Exception ex)
            {
                Log("Static error: " + ex.Message);
                SendHtml(stream, 500, "Error", "<h1>500</h1><p>读取文件失败。</p>");
            }
        }

        private static string MimeType(string path)
        {
            string ext = (Path.GetExtension(path) ?? "").ToLowerInvariant();
            switch (ext)
            {
                case ".html": return "text/html; charset=utf-8";
                case ".css": return "text/css; charset=utf-8";
                case ".js": return "application/javascript; charset=utf-8";
                case ".json": return "application/json; charset=utf-8";
                case ".svg": return "image/svg+xml";
                case ".png": return "image/png";
                case ".jpg": return "image/jpeg";
                case ".jpeg": return "image/jpeg";
                case ".ico": return "image/x-icon";
                case ".md": return "text/plain; charset=utf-8";
                case ".txt": return "text/plain; charset=utf-8";
                case ".woff": return "font/woff";
                case ".woff2": return "font/woff2";
                default: return "application/octet-stream";
            }
        }

        private static byte[] ReadStateBytes()
        {
            lock (fileLock)
            {
                if (!File.Exists(statePath))
                {
                    return Encoding.UTF8.GetBytes("{}");
                }
                return File.ReadAllBytes(statePath);
            }
        }

        private static void SaveState(string json)
        {
            if (string.IsNullOrWhiteSpace(json)) throw new Exception("empty body");
            JavaScriptSerializer ser = new JavaScriptSerializer();
            ser.MaxJsonLength = 40 * 1024 * 1024;
            object parsed = ser.DeserializeObject(json);
            if (parsed == null) throw new Exception("invalid json");
            string trimmed = json.TrimStart();
            if (!trimmed.StartsWith("{") && !trimmed.StartsWith("[")) throw new Exception("state must be a json object");

            lock (fileLock)
            {
                string todayBackup = Path.Combine(backupDir, "progress-" + DateTime.Now.ToString("yyyyMMdd") + ".json");
                if (File.Exists(statePath) && !File.Exists(todayBackup))
                {
                    try { File.Copy(statePath, todayBackup); } catch (Exception) { }
                }
                string tmp = statePath + ".tmp";
                File.WriteAllText(tmp, json, new UTF8Encoding(false));
                if (File.Exists(statePath))
                {
                    try { File.Replace(tmp, statePath, null); }
                    catch (Exception)
                    {
                        File.Copy(tmp, statePath, true);
                        try { File.Delete(tmp); } catch (Exception) { }
                    }
                }
                else
                {
                    File.Move(tmp, statePath);
                }
            }
        }

        private static void SendJson(NetworkStream stream, int status, string json)
        {
            byte[] bytes = Encoding.UTF8.GetBytes(json);
            SendBytes(stream, status, StatusText(status), bytes, "application/json; charset=utf-8", "");
        }

        private static void SendHtml(NetworkStream stream, int status, string title, string body)
        {
            string html = "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><title>" + title + "</title></head><body style=\"font-family:Microsoft YaHei,sans-serif;padding:40px\">" + body + "</body></html>";
            SendBytes(stream, status, StatusText(status), Encoding.UTF8.GetBytes(html), "text/html; charset=utf-8", "");
        }

        private static void SendBytes(NetworkStream stream, int status, string statusText, byte[] bytes, string contentType, string extraHeaders)
        {
            StringBuilder head = new StringBuilder();
            head.Append("HTTP/1.1 ").Append(status).Append(" ").Append(statusText).Append("\r\n");
            head.Append("Content-Type: ").Append(contentType).Append("\r\n");
            head.Append("Content-Length: ").Append(bytes.Length).Append("\r\n");
            head.Append("Connection: close\r\n");
            head.Append("Cache-Control: no-store, no-cache, must-revalidate\r\n");
            head.Append("X-Content-Type-Options: nosniff\r\n");
            head.Append("Referrer-Policy: no-referrer\r\n");
            head.Append("X-Frame-Options: DENY\r\n");
            if (!string.IsNullOrEmpty(extraHeaders)) head.Append(extraHeaders);
            head.Append("\r\n");
            byte[] headBytes = Encoding.ASCII.GetBytes(head.ToString());
            stream.Write(headBytes, 0, headBytes.Length);
            if (bytes.Length > 0) stream.Write(bytes, 0, bytes.Length);
            stream.Flush();
        }

        private static string StatusText(int status)
        {
            switch (status)
            {
                case 200: return "OK";
                case 403: return "Forbidden";
                case 404: return "Not Found";
                case 405: return "Method Not Allowed";
                case 413: return "Payload Too Large";
                case 500: return "Internal Server Error";
                default: return "OK";
            }
        }

        private static string JsonString(string value)
        {
            if (value == null) return "null";
            return "\"" + value.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "\\r").Replace("\n", "\\n") + "\"";
        }

        private static void WriteInfo()
        {
            string info = "{\"port\":" + port + ",\"pid\":" + Process.GetCurrentProcess().Id + ",\"startedAt\":\"" + DateTime.Now.ToString("yyyy-MM-ddTHH:mm:ss") + "\",\"root\":" + JsonString(rootDir) + "}";
            try { File.WriteAllText(infoPath, info, new UTF8Encoding(false)); } catch (Exception) { }
        }

        private static int FindRunningPort()
        {
            try
            {
                if (File.Exists(infoPath))
                {
                    JavaScriptSerializer ser = new JavaScriptSerializer();
                    Dictionary<string, object> info = ser.Deserialize<Dictionary<string, object>>(File.ReadAllText(infoPath, Encoding.UTF8));
                    if (info != null && info.ContainsKey("port"))
                    {
                        int p = Convert.ToInt32(info["port"]);
                        if (IsGkbsPort(p)) return p;
                    }
                }
            }
            catch (Exception) { }
            for (int p = 51888; p <= 51897; p++)
            {
                if (IsGkbsPort(p)) return p;
            }
            return 0;
        }

        private static bool IsGkbsPort(int p)
        {
            try
            {
                using (TcpClient client = new TcpClient())
                {
                    IAsyncResult ar = client.BeginConnect("127.0.0.1", p, null, null);
                    if (!ar.AsyncWaitHandle.WaitOne(350)) return false;
                    client.EndConnect(ar);
                    client.ReceiveTimeout = 600;
                    NetworkStream s = client.GetStream();
                    byte[] req = Encoding.ASCII.GetBytes("GET /api/ping HTTP/1.0\r\nHost: 127.0.0.1\r\n\r\n");
                    s.Write(req, 0, req.Length);
                    byte[] buf = new byte[1024];
                    int n = s.Read(buf, 0, buf.Length);
                    if (n <= 0) return false;
                    string text = Encoding.ASCII.GetString(buf, 0, n);
                    return text.IndexOf("\"app\":\"gkbs\"", StringComparison.OrdinalIgnoreCase) >= 0;
                }
            }
            catch (Exception)
            {
                return false;
            }
        }

        private static void OpenBrowser(int p)
        {
            string url = "http://127.0.0.1:" + p + "/";
            try
            {
                string edge = FindEdge();
                if (!string.IsNullOrEmpty(edge))
                {
                    ProcessStartInfo psi = new ProcessStartInfo(edge, "--app=" + url + " --window-size=1460,980 --no-first-run --no-default-browser-check");
                    psi.UseShellExecute = false;
                    Process.Start(psi);
                }
                else
                {
                    ProcessStartInfo psi = new ProcessStartInfo(url);
                    psi.UseShellExecute = true;
                    Process.Start(psi);
                }
            }
            catch (Exception ex)
            {
                Log("Open browser error: " + ex.Message);
                try
                {
                    ProcessStartInfo psi = new ProcessStartInfo(url);
                    psi.UseShellExecute = true;
                    Process.Start(psi);
                }
                catch (Exception ex2)
                {
                    Log("Fallback browser error: " + ex2.Message);
                }
            }
        }

        private static string FindEdge()
        {
            List<string> candidates = new List<string>();
            string pf86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)");
            string pf = Environment.GetEnvironmentVariable("ProgramFiles");
            string local = Environment.GetEnvironmentVariable("LocalAppData");
            if (!string.IsNullOrEmpty(pf86)) candidates.Add(Path.Combine(pf86, @"Microsoft\Edge\Application\msedge.exe"));
            if (!string.IsNullOrEmpty(pf)) candidates.Add(Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe"));
            if (!string.IsNullOrEmpty(local)) candidates.Add(Path.Combine(local, @"Microsoft\Edge\Application\msedge.exe"));
            for (int i = 0; i < candidates.Count; i++)
            {
                if (File.Exists(candidates[i])) return candidates[i];
            }
            return "";
        }

        private static void Log(string message)
        {
            try
            {
                if (string.IsNullOrEmpty(logPath)) return;
                File.AppendAllText(logPath, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + message + Environment.NewLine, new UTF8Encoding(false));
            }
            catch (Exception) { }
        }
    }
}
