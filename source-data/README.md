# source-data 说明

本目录保留题库的原始来源和整理结果，便于核对与二次修改。普通使用不需要打开这里。

| 文件/目录 | 用途 | 是否被 `tools/build_data.py` 直接读取 |
|---|---|---|
| `diuci_poems.json` | chinese-language-k12 的高中古诗文元数据（全文、必背句段、课标编号等） | 是 |
| `chinese_md/` | chinese-language-k12 的高中篇目 Markdown（参考译文、教材说明等） | 是 |
| `english_highschool_6008.json` | KyleBing/english-vocabulary 高中词库原始 6008 条 | 是 |
| `chemistry_draft.json` | 化学 18 单元、117 条目（旧题库，供自动转短空和提取方程式） | 是 |
| `chemistry_blanks.json` | 化学短空 151 题（按条目 id 对应；与旧题自动短空合并去重后为 161 题） | 是 |
| `biology_draft.json` | 生物 15 单元、110 条目（旧题库，供自动转短空） | 是 |
| `biology_blanks.json` | 生物短空 174 题（按条目 id 对应；与旧题自动短空合并后为 261 题） | 是 |
| `english_extra_draft.json` | 英语语法/短语/写作 4 单元、80 条目、107 题 | 是 |
| `english_wordformation.json` | 英语词形转换 1 单元、53 条目、98 题 | 是 |
| `chinese_extra_cloze.json` | 语文理解性默写 29 篇、46 题 | 是 |
| `focus_sets.json` | 四科复习分组与例题类型标签；非官方考频预测 | 是 |
| `memory_chinese.json` | 语文情境默写记忆卡（20张，指定题/开放题例分开标注） | 是 |
| `memory_english.json` | 英语语境、词形与搭配辨析卡（17张） | 是 |
| `memory_sciences.json` | 化学/生物条件对比记忆卡（各16张） | 是 |
| `ngsl_12_stats.csv` | NGSL 1.2 lemma 词频排名（Browne 等；CC BY-SA 4.0） | 是 |
| `ngsl_12_lemmatized_for_teaching.csv` | NGSL 1.2 适合教学的词形映射（用于把派生/屈折形式映射到词条排名） | 是 |
| `english_pronunciations.json` | 英语IPA来源映射（当前覆盖3718/3744，ipa-dict en_US + 少量Wiktionary-derived补充） | 是 |


> `data/content/bank.json` 和 `data/build-warnings.txt` 是构建时生成文件；公开仓库用 `.gitignore` 排除，不需要手动维护。未随本公开副本分发的人工核对资料不参与构建。

## 陕西官方范围

构建时以陕西省官方文件核对教材版本与选考范围，详见 `../docs/SHAANXI.md`。语文60篇为课标分组衍生的优先背记组，不是陕西单独发布的封闭考查目录；课标其余12篇和13篇教材拓展另列。

## 重点背记卡与练习分组

`memory_chinese.json`按篇目id挂卡；`memory_english.json`和`memory_sciences.json`按单元id挂卡。卡片提示语、答案、易混点和理解线索由项目自行组织；点击单元页的卡片先回忆，再展开答案。

`focus_sets.json`记录主/次复习顺序。语文把全国Ⅱ卷(陕西使用)的指定篇目题、开放作答参考示例与全国Ⅰ跨卷对照分开标注；英语/化学/生物分组表示本站学习顺序，不是官方考频或预测。英语另有 NGSL 1.2 一般英语词频视图（核心1–1000、1001–2000、2001–2809）；它不是高考词频榜。未匹配词归“词库补充”，不能据此说它低频或不重要。界面不即时联网，词频来源映射与题库一同在生成时打包到`bank.js`。

## 公开教辅来源

`chemistry_blanks.json`、`biology_blanks.json`、`english_wordformation.json`、`chinese_extra_cloze.json` 的命题角度参考了公开可见的教辅/资料（21 世纪教育网化学默写小纸条、人人文库/51 教学/金锄头生物知识点提纲填空、金锄头英语词形转换与语文默写练习题）。只参考“哪些词是高频关键空”，题干和解析均为重新组织；具体链接见 `docs/DATA_SOURCES.md`。

## 数据结构

### 语文

`diuci_poems.json` 中每篇高中诗文的关键字段：

- `title` / `author` / `dynasty`
- `fullLinesPunct`：全文分段
- `linesPunct`：必背句段
- `gaokaoGroup` / `gaokaoNo` / `gaokaoSince`：课标分组、编号、启用年份
- `recite`：`full` / `section`
- 构建时还会生成内部 `scope`：`gaokao` 表示“60篇优先背记组”（名称为历史兼容，不表示陕西排他性清单），`curriculum` 表示课标选修组，`textbook` 表示教材拓展。上游的 `gaokaoSince` 只保留作来源数据字段，不用于推断陕西精确考频。
- `textbookStatus`：教材收录情况
- `_path`：对应的 Markdown 路径

Markdown 中的 `## 译文` 为参考译文；`## 必背名句`、`## 全文`、`## 收录范围` 等用于人工核对。

### 英语

`english_highschool_6008.json` 为数组，每项：

```json
{
  "word": "abandon",
  "translations": [{"translation": "遗弃；放弃", "type": "v"}],
  "phrases": [{"phrase": "abandon ship", "translation": "弃船"}]
}
```

同一个 word 可能有多个重复条目，构建脚本负责合并、过滤和排序。

### 化学/生物/英语专项

顶层结构：

```json
{
  "units": [
    {
      "id": "chem-u01",
      "name": "单元名",
      "group": "必修第一册",
      "order": 1,
      "desc": "简介",
      "source": "教材出处",
      "items": [
        {
          "id": "chem-u01-i01",
          "title": "条目标题",
          "tags": ["方程式"],
          "study": ["要点 1", "要点 2"],
          "note": "易错提醒",
          "quizzes": [
            {
              "kind": "fixed",
              "prompt": "题干",
              "answer": "答案",
              "accept": ["可接受写法"],
              "normalize": "chem",
              "explain": "解析",
              "label": "题型标签"
            }
          ]
        }
      ]
    }
  ],
  "sources": [...]
}
```

- `kind: fixed`：固定答案，必须有 `answer`、`accept`（至少含 `answer` 本身）、`normalize`。
- `kind: self`：开放题，`answer` 为完整参考答案，不需要 `accept` / `normalize`。
- 题目的 `id` 由构建脚本按条目顺序生成；修改/增删条目后，旧错题仍能在错题本中保留快照。

## 修改流程

1. 先备份 `data\progress.json`（如果你已经学习过）。
2. 修改本目录的源数据。
3. 运行 `python tools\build_data.py`。
4. 刷新页面；原来做过的题按题目 ID 继续匹配，匹配不上的旧错题仍可用快照重做。

注意：修改 `chemistry_draft.json`/`biology_draft.json` 时，请自己检查 JSON 合法性；构建脚本遇到缺题、空单元或重复 ID 会直接报错，这比悄悄生成坏数据更安全。
