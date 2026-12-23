# 第三方数据与许可声明 / Third-Party Notices

本文件随本仓库/发布包一起分发。若再分发本应用，请保留本文件及 `app\licenses\THIRD_PARTY_NOTICES.md`。

---

## 1. chinese-language-k12 / 丢词大作战（语文古诗文数据）

- 项目：**chinese-language-k12**（data/poems.json、poems/高中/**/*.md）
- 地址：<https://github.com/diuci/chinese-language-k12>
- 使用内容：高中古诗文的原文、标题/作者/朝代元数据、必背句段、参考译文、教材说明和课标篇目编排。
- 权利状态：
  - 古诗文原文：**公有领域**；
  - 注释、译文、赏析与选篇编排：**CC BY 4.0**（Creative Commons Attribution 4.0 International）。
- 许可链接：<https://creativecommons.org/licenses/by/4.0/>
- 署名：**来源：chinese-language-k12 / 丢词大作战**。
- 本应用的改动：筛选高中篇目；把“课标 72 篇 + 教材拓展”重组为学习单元；补充少量作者校正；从对齐译文生成题目；增加 58 组人工校对的译文；对文本做标点、结构和前端口径调整。上述改动不表示原作者认可本应用。

---

## 2. KyleBing/english-vocabulary（高中英语词库）

- 项目：**english-vocabulary**（json/2-高中-顺序.json）
- 地址：<https://github.com/KyleBing/english-vocabulary>
- 许可：**BSD 3-Clause License**
- 使用内容：高中英语词条、中文释义、常用短语。
- 本应用的改动：按词条去重合并；过滤人名/地名/部分缩写义项；限制义项数量；校正 `a`、`an`、`am`、`can`、`the` 的基础释义；增加 `an`。不表示原作者认可本应用。

### BSD 3-Clause License（原文保留）

```text
BSD 3-Clause License

Copyright (c) 2022-2026, KyleBing

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

---

## 3. ipa-dict 英语IPA词典 / DictionaryAPI补充

- 主要项目：**ipa-dict**，地址：[open-dict-data/ipa-dict](https://github.com/open-dict-data/ipa-dict)，数据文件：[en_US.txt](https://raw.githubusercontent.com/open-dict-data/ipa-dict/master/data/en_US.txt)。它提供英美英语等多种语言/变体的IPA词表，说明称数据经过人工和半自动整理，并以音位转写为主。
- 本应用使用：将 `english_highschool_6008.json` 去重后的英语词条匹配到 `english_pronunciations.json`；词卡显示 General American IPA（同一词有多个读音时以逗号分开）。少量IPA-Dict未覆盖词条使用 [DictionaryAPI.dev](https://dictionaryapi.dev/) 返回的Wiktionary-derived IPA作为补充，并在源文件中记录 `pronunciationSources`。
- ipa-dict仓库整体许可证为 **MIT**，但其 README说明各上游数据的原许可可能不同；本应用保留MIT与上游来源说明。补充词的发音版权/许可以DictionaryAPI与其上游Wiktionary条目为准，不把这些补充音标当成官方教材标注。
- 本应用没有下载音频；“发音”按钮仍调用浏览器本地语音合成。音标是学习提示，不替代学校教材、词典或教师校音。

### MIT License（ipa-dict原文）

```text
The MIT License (MIT)

Copyright (c) 2016 dohliam

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 4. 中国教育在线《高中生必背 72 篇古诗文》

- 地址：<https://www.eol.cn/e_html/gsw72/>
- 使用方式：仅用于核对 72 篇目录和补齐公有领域的《山居秋暝》《朝天子·咏喇叭》文本；其页面整理内容未整体复制。
- 说明：页面中的整理、排版、注释等权利归原网站/原作者所有；本应用不使用其版式或非公有领域内容。

---

## 5. 人民教育出版社高中化学、生物学教材

- 地址：<https://www.pep.com.cn/>
- 使用方式：依据人教版高中化学（2019/2023）和生物学（2019）教材目录、核心概念和常见实验结论，人工整理成学习提纲与检测题。
- 本应用未复制教材中的插图、版式、习题原文或大段正文；化学、生物内容为学习性摘要。
- 若需引用教材原文或用于教学出版，请另行取得相应授权。

---

## 6. 其他参考资料

以下资料仅用于范围核对或教学设计参考，未将其实质内容整体复制进应用：

- 普通高中语文/英语课程标准（教育部）
- 人教社教材培训资料、课程目录
- 学科网相关教材目录页
- 国家中小学智慧教育平台课程目录
- 中国教育考试网高考试题评析
- 墨墨背单词帮助中心、墨墨记忆卡帮助文档
- Quizlet 帮助中心
- 扇贝产品介绍
- 公开教辅资料（仅用于参考“哪些空是关键词”，题目和解析均为重新组织，未收录其版式或整段内容）：
  - 21 世纪教育网化学知识点默写小纸条（必修 1、选择性必修 1 等）
  - 人人文库/51 教学/金锄头高中生物知识点提纲填空（必修 1、必修 2、选择性必修 3 等）
  - 金锄头高中英语语法填空高频词形转换
  - 金锄头高中语文古诗文默写练习题
- **New General Service List (NGSL) 1.2**：Browne, C., Culligan, B., & Phillips, J.。使用其 SFI Rank 与教学词形文件给现有英语词库生成一般英语词频视图；不是中国/陕西高考词频数据。项目内对应文件为 `source-data/ngsl_12_stats.csv` 与 `source-data/ngsl_12_lemmatized_for_teaching.csv`。原许可为 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)；来源与下载页：[NGSL 1.2](https://www.newgeneralservicelist.com/new-general-service-list)，[统计榜](https://www.newgeneralservicelist.com/s/NGSL_12_stats.csv)，[教学词形](https://www.newgeneralservicelist.com/s/NGSL_12_lemmatized_for_teaching.csv)。
- 重点背记与题型参考（只用于教材核对、辨析设计及识别题型，不表示命题频率预测）：
  - 2025—2026 新高考语文情境式名句默写真题与答案汇编
  - 21 世纪教育网 2026 届高考语文名句默写冲刺专项
  - 学科网 2026 届高考英语重难点一轮专项合集
  - 2027 高考英语 50 个极易写错高频名词变形
  - 2026 年高考化学应考策略、2026 年高考化学终极冲刺抢分清单
  - 51 教学 2026 年高考生物 5 本书易错考点
  - 高中生物 30 大核心考点易错辨析
  - 人民教育出版社教材配套学习资料、Cambridge Dictionary、BBC Learning English、OpenStax：用于核对记忆卡中的术语、搭配和条件
  - Dunlosky 等学习策略综述、AERO分散练习指南：用于设计“先回忆—看反馈—间隔再测”的流程；本站间隔具体天数属产品设定
- 陕西官方政策、教材选用和考试文件（仅作为范围与教材版本依据，不作为题库内容）：
  - 陕西省普通高中新课程新教材拟选用结果公示（2021）
  - 陕西省普通高中新课程新教材实施意见（2021）
  - 陕西省普通高中学业水平考试实施办法（2022 修订，选择考试范围）
  - 2025 年陕西省普通高校招生考试和录取工作实施方案解读
  - 陕西省普通高中学业水平选择性考试试卷结构（2024）
  - 教育部关于高考依据课程标准命题的政策答复、2025 修订高中课程标准检索与解读

相关链接见 [DATA_SOURCES.md](DATA_SOURCES.md) 和 [SHAANXI.md](SHAANXI.md)。

---

## 7. 本应用自身

- 应用代码、界面、本地服务与人工整理内容：为本项目原创实现，用于个人学习。
- 本应用不是任何教材出版社、考试机构或学习产品公司的官方产品，也未获得其背书。
- 你可以为了个人学习复制和修改本文件夹；公开再分发时请遵守上述第三方许可，并保留本声明。
