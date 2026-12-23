# -*- coding: utf-8 -*-
"""Build D:\\gkbs\\app\\data\\bank.js from curated source data.

Sources:
- Chinese: diuci/k12-chinese-poetry (CC BY 4.0 annotations/arrangement; public-domain texts)
  plus 中国教育在线《高中生必背72篇古诗文》 for two missing poems.
- English: KyleBing/english-vocabulary (BSD-3-Clause), deduplicated/merged.
- Chemistry/Biology/English extras: reviewed local drafts in source-data.
"""
import csv
import json
import os
import re
import sys
from collections import OrderedDict
from pathlib import Path

ROOT = Path(os.environ.get("GKBS_ROOT", Path(__file__).resolve().parent.parent)).resolve()
SRC = ROOT / "source-data"
OUT = ROOT / "app" / "data" / "bank.js"
MD_ROOT = SRC / "chinese_md"

SOURCES = [
    {
        "name": "chinese-language-k12 高中古诗文",
        "org": "diuci / 丢词大作战",
        "url": "https://github.com/diuci/chinese-language-k12",
        "license": "诗文原文公有领域；注释、译文与选篇编排 CC BY 4.0",
        "use": "语文课标72篇、教材拓展篇目及参考译文",
    },
    {
        "name": "中国教育在线《高中生必背72篇古诗文》",
        "org": "中国教育在线",
        "url": "https://www.eol.cn/e_html/gsw72/",
        "license": "仅用于核对篇目与补齐《山居秋暝》《朝天子·咏喇叭》",
        "use": "语文目录核对",
    },
    {
        "name": "KyleBing/english-vocabulary 高中词库",
        "org": "KyleBing",
        "url": "https://github.com/KyleBing/english-vocabulary",
        "license": "BSD-3-Clause",
        "use": "英语词汇（原始6008条，去重合并为3744条，含补充的 an）",
    },
    {
        "name": "ipa-dict en_US IPA wordlist + DictionaryAPI supplements",
        "org": "open-dict-data / dohliam; DictionaryAPI.dev (Wiktionary-derived entries)",
        "url": "https://github.com/open-dict-data/ipa-dict",
        "license": "MIT for ipa-dict en_US; supplemental entries retain upstream Wiktionary/entry license; details in THIRD_PARTY_NOTICES.md",
        "use": "为现有英语词条匹配General American/补充IPA；多发音保留逗号分隔"
    },
    {
        "name": "New General Service List (NGSL) 1.2",
        "org": "Browne, Culligan & Phillips / New General Service List Project",
        "url": "https://www.newgeneralservicelist.com/new-general-service-list",
        "license": "CC BY-SA 4.0 International",
        "use": "通用英语词频排名（学习排序参考；不是高考或陕西命题频率）",
    },
    {
        "name": "人教版普通高中教科书·化学",
        "org": "人民教育出版社",
        "url": "https://www.pep.com.cn/",
        "license": "教材内容用于学习；本应用为知识点整理",
        "use": "化学必修第一、二册，选择性必修1—3",
    },
    {
        "name": "人教版普通高中教科书·生物学",
        "org": "人民教育出版社",
        "url": "https://www.pep.com.cn/",
        "license": "教材内容用于学习；本应用为知识点整理",
        "use": "生物必修1、2，选择性必修1—3",
    },
    {
        "name": "普通高中英语课程标准（2017年版2020年修订）",
        "org": "中华人民共和国教育部",
        "url": "http://www.moe.gov.cn/",
        "license": "官方课程文件",
        "use": "英语词汇量与语法、写作要求",
    },
    {
        "name": "墨墨背单词 / 墨墨记忆卡帮助文档",
        "org": "墨墨",
        "url": "https://www.maimemo.com/help30",
        "license": "产品帮助文档，仅参考交互设计",
        "use": "认识/模糊/忘记反馈与复习间隔设计",
    },
    {
        "name": "Quizlet 帮助中心",
        "org": "Quizlet",
        "url": "https://help.quizlet.com/hc/zh-tw/articles/360030841732",
        "license": "产品帮助文档，仅参考交互设计",
        "use": "闪卡—学习—测试—拼写的学习闭环",
    },
    {
        "name": "扇贝单词",
        "org": "扇贝",
        "url": "https://web.shanbay.com/company/jieshao",
        "license": "产品介绍，仅参考交互设计",
        "use": "学后检测、错题强化与学习路径",
    },
]

# Key lines whose translations are not line-aligned in the source Markdown.
# They supplement the automatically aligned poetry translations.
MANUAL_TRANSLATIONS = {
    "《论语》十二章": [
        ("君子食无求饱，居无求安，敏于事而慎于言，就有道而正焉，可谓好学也已。",
         "君子吃饭不追求饱足，居住不追求安逸，做事勤勉而说话谨慎，接近有道德的人来匡正自己，就可以说是好学了。"),
        ("士不可以不弘毅，任重而道远。",
         "读书人不可以不胸怀宽广、意志坚强，因为责任重大，道路遥远。"),
        ("己所不欲，勿施于人。",
         "自己不愿意承受的，不要施加给别人。"),
        ("《诗》可以兴，可以观，可以群，可以怨。",
         "《诗经》可以激发人的情志，可以观察社会风俗，可以团结人群，可以讽刺时政。"),
    ],
    "屈原列传": [
        ("其文约，其辞微，其志洁，其行廉。",
         "他的文笔简约，言辞含蓄，志趣高洁，品行端正。"),
    ],
    "谏太宗十思疏": [
        ("居安思危，戒奢以俭。",
         "处在安逸的环境中要想到危险，戒除奢侈而崇尚节俭。"),
        ("载舟覆舟，所宜深慎。",
         "水能载舟也能覆舟，这是应当深切谨慎对待的。"),
    ],
    "师说": [
        ("是故弟子不必不如师，师不必贤于弟子。",
         "因此学生不一定不如老师，老师也不一定比学生贤能。"),
        ("闻道有先后，术业有专攻。",
         "懂得道理有先有后，学术技艺各有专门的研究。"),
    ],
    "六国论": [
        ("六国破灭，非兵不利，战不善，弊在赂秦。",
         "六国灭亡，不是武器不锋利、仗打得不好，弊病在于贿赂秦国。"),
        ("以地事秦，犹抱薪救火，薪不尽，火不灭。",
         "用土地侍奉秦国，就好像抱着柴草去救火，柴草烧不完，火就不会熄灭。"),
    ],
    "答司马谏议书": [
        ("至于怨诽之多，则固前知其如此也。",
         "至于怨恨诽谤如此之多，那本来就是我事先就知道会这样的。"),
    ],
    "项脊轩志": [
        ("庭有枇杷树，吾妻死之年所手植也，今已亭亭如盖矣。",
         "庭院里有棵枇杷树，是我妻子去世那年亲手栽种的，如今已经高高挺立，像伞盖一样了。"),
    ],
    "子路、曾皙、冉有、公西华侍坐": [
        ("莫春者，春服既成，冠者五六人，童子六七人，浴乎沂，风乎舞雩，咏而归。",
         "暮春时节，春天的衣服已经穿上了，五六个成年人、六七个少年，在沂水里洗洗澡，在舞雩台上吹吹风，唱着歌回家。"),
    ],
    "报任安书": [
        ("亦欲以究天人之际，通古今之变，成一家之言。",
         "也想用它来探究天道与人事的关系，贯通古今的变化，形成一家之言。"),
        ("人固有一死，或重于泰山，或轻于鸿毛。",
         "人本来都有一死，有的比泰山还重，有的比鸿毛还轻。"),
    ],
    "过秦论（上）": [
        ("仁义不施，而攻守之势异也。",
         "不施行仁义，夺取天下和守住天下的形势就不同了。"),
    ],
    "过秦论": [
        ("仁义不施，而攻守之势异也。",
         "不施行仁义，夺取天下和守住天下的形势就不同了。"),
    ],
    "五代史伶官传序": [
        ("忧劳可以兴国，逸豫可以亡身。",
         "忧虑操劳可以使国家兴盛，安逸享乐可以使自身灭亡。"),
        ("夫祸患常积于忽微，而智勇多困于所溺。",
         "祸患常常从细微的事情积累起来，而有智慧有勇气的人大多被自己沉溺的事物困扰。"),
    ],
    "石钟山记": [
        ("事不目见耳闻，而臆断其有无，可乎？",
         "事情没有亲眼看到、亲耳听到，就主观推断它的有无，可以吗？"),
    ],
    "登泰山记": [
        ("苍山负雪，明烛天南。",
         "青黑色的山峰背着白雪，雪光照亮了南面的天空。"),
    ],
    "种树郭橐驼传": [
        ("顺木之天，以致其性焉尔。",
         "顺应树木的自然生长规律，让它们按照自己的本性生长罢了。"),
    ],
    "《孟子》一则": [
        ("其为气也，至大至刚，以直养而无害，则塞于天地之间。",
         "这种气，极其宏大、极其刚强，用正直去培养它而不加损害，就会充满天地之间。"),
    ],
    "《老子》八章": [
        ("上善若水，水善利万物而不争。",
         "最高的善像水一样，水善于滋润万物而不与万物相争。"),
        ("知人者智，自知者明。",
         "了解别人的人有智慧，了解自己的人清醒。"),
    ],
    "上枢密韩太尉书": [
        ("文者气之所形，然文不可以学而能，气可以养而致。",
         "文章是作者气质的外在表现，然而文章不能只靠学习就会写，气质可以通过修养获得。"),
    ],
    "滕王阁序": [
        ("落霞与孤鹜齐飞，秋水共长天一色。",
         "落霞与孤鹜一起飞翔，秋水与长天一色相连。"),
        ("老当益壮，宁移白首之心？穷且益坚，不坠青云之志。",
         "年纪老了应当更加壮志不减，哪能在白头时改变心意？处境困窘应当更加坚定，不能放弃凌云壮志。"),
    ],
    "兰亭集序": [
        ("仰观宇宙之大，俯察品类之盛。",
         "抬头仰望宇宙的广阔，低头细察万物种类的繁盛。"),
        ("固知一死生为虚诞，齐彭殇为妄作。",
         "本来就知道把生死看得一样是虚妄荒诞的，把长寿和短命等同起来是胡乱编造的。"),
    ],
    "归去来兮辞": [
        ("悟已往之不谏，知来者之可追。",
         "明白过去的错误已经无法挽回，知道未来的事情还可以补救。"),
        ("云无心以出岫，鸟倦飞而知还。",
         "云气自然而然地飘出山穴，鸟儿飞倦了就知道返回。"),
    ],
    "陈情表": [
        ("臣无祖母，无以至今日；祖母无臣，无以终余年。",
         "我没有祖母，就没有今天；祖母没有我，就无法度过余生。"),
        ("乌鸟私情，愿乞终养。",
         "像乌鸦反哺一样的私情，希望让我为祖母养老送终。"),
    ],
    "赤壁赋": [
        ("寄蜉蝣于天地，渺沧海之一粟。",
         "像蜉蝣一样寄身于天地之间，渺小得像大海里的一粒谷子。"),
        ("逝者如斯，而未尝往也；盈虚者如彼，而卒莫消长也。",
         "流逝的江水像这样，却未曾真正流走；时圆时缺的月亮像那样，却最终没有增减。"),
    ],
    "阿房宫赋": [
        ("秦人不暇自哀，而后人哀之；后人哀之而不鉴之，亦使后人而复哀后人也。",
         "秦人来不及为自己哀叹，后代人哀叹他们；后代人哀叹却不引以为鉴，又会让更后代的人来哀叹后代人了。"),
    ],
    "劝学": [
        ("锲而舍之，朽木不折；锲而不舍，金石可镂。",
         "雕刻一下就放弃，腐朽的木头也刻不断；坚持不懈地雕刻，金石也能雕刻成功。"),
    ],
    "逍遥游": [
        ("夫子固拙于用大矣。",
         "先生实在是不善于使用大的东西啊。"),
    ],
    "谏逐客书": [
        ("太山不让土壤，故能成其大；河海不择细流，故能就其深。",
         "泰山不拒绝土壤，所以能成就它的高大；河海不挑剔细流，所以能成就它的深广。"),
    ],
    "季氏将伐颛臾": [
        ("不患寡而患不均，不患贫而患不安。",
         "不担心人口少而担心分配不均，不担心贫穷而担心不安定。"),
        ("既来之，则安之。",
         "已经使他们来了，就要使他们安心。"),
    ],
    "大学": [
        ("自天子以至于庶人，壹是皆以修身为本。",
         "从天子一直到普通人，全都把修养品德作为根本。"),
    ],
    "中庸": [
        ("博学之，审问之，慎思之，明辨之，笃行之。",
         "广博地学习，详尽地询问，慎重地思考，清楚地辨别，切实地实行。"),
    ],
    "礼运": [
        ("大道之行也，天下为公。",
         "在大道施行的时候，天下是天下人所共有的。"),
    ],
    "黄冈竹楼记": [
        ("夏宜急雨，有瀑布声；冬宜密雪，有碎玉声。",
         "夏天适合听急雨，有瀑布般的声音；冬天适合听密雪，有碎玉般的声音。"),
    ],
    "古代文论选段": [
        ("感人心者，莫先乎情，莫始乎言，莫切乎声，莫深乎义。",
         "感动人心的，没有比感情更先的，没有比语言更早的，没有比声音更切近的，没有比意义更深刻的。"),
    ],
    "离骚": [
        ("路漫漫其修远兮，吾将上下而求索。",
         "道路漫长而遥远啊，我将上天入地不懈地追求探索。"),
    ],
    "山居秋暝": [
        ("明月松间照，清泉石上流。",
         "明月透过松林洒下清辉，清泉在山石上淙淙流淌。"),
    ],
    "朝天子·咏喇叭": [
        ("眼见的吹翻了这家，吹伤了那家，只吹的水尽鹅飞罢！",
         "眼看着吹垮了这家，吹伤了那家，只吹得水干鹅飞才罢休！"),
    ],
    "孔雀东南飞": [
        ("君当作磐石，妾当作蒲苇。蒲苇纫如丝，磐石无转移。",
         "你应当像磐石，我应当像蒲苇。蒲苇柔韧如丝，磐石不会转移。"),
    ],
    "苏武传": [
        ("武留匈奴凡十九岁，始以强壮出，及还，须发尽白。",
         "苏武留在匈奴共十九年，当初壮年出使，等到回来时，胡须和头发全都白了。"),
    ],
    "鸿门宴": [
        ("今者项庄拔剑舞，其意常在沛公也。",
         "现在项庄拔剑起舞，他的意图常常在沛公身上。"),
    ],
    "烛之武退秦师": [
        ("焉用亡郑以陪邻？邻之厚，君之薄也。",
         "哪里用得着灭亡郑国来增加邻国（晋国）的土地呢？邻国实力雄厚了，您秦国的实力就相对削弱了。"),
    ],
    "齐桓晋文之事": [
        ("老吾老，以及人之老；幼吾幼，以及人之幼。",
         "敬爱自己的老人，推广到敬爱别人的老人；爱护自己的孩子，推广到爱护别人的孩子。"),
    ],
    "与妻书": [
        ("吾至爱汝，即此爱汝一念，使吾勇于就死也。",
         "我非常爱你，就因为爱你的这一念，使我勇于去死。"),
    ],
    "人皆有不忍人之心": [
        ("恻隐之心，仁之端也；羞恶之心，义之端也；辞让之心，礼之端也；是非之心，智之端也。",
         "同情之心是仁的开端，羞恶之心是义的开端，辞让之心是礼的开端，是非之心是智的开端。"),
    ],
    "庖丁解牛": [
        ("臣之所好者道也，进乎技矣。",
         "我所喜好的是道，已经超过技艺了。"),
    ],
    "游园": [
        ("原来姹紫嫣红开遍，似这般都付与断井颓垣。",
         "原来姹紫嫣红开遍，却都付与了断井颓垣。"),
    ],
    "兼爱": [
        ("若使天下兼相爱，爱人若爱其身，犹有不孝者乎？",
         "假使天下的人都能相亲相爱，爱别人就像爱自己，还会有不孝的人吗？"),
        ("故天下兼相爱则治，交相恶则乱。",
         "所以天下人互相亲爱就安定，互相憎恶就混乱。"),
    ],
}

AUTHOR_OVERRIDES = {
    "《论语》十二章": "孔子弟子及再传弟子",
    "子路、曾皙、冉有、公西华侍坐": "《论语》",
    "季氏将伐颛臾": "《论语》",
    "《孟子》一则": "孟子",
    "大学": "《礼记》",
    "中庸": "《礼记》",
    "礼运": "《礼记》",
    "逍遥游": "庄子",
    "静女": "《诗经·邶风》",
    "无衣": "《诗经·秦风》",
    "氓": "《诗经·卫风》",
    "涉江采芙蓉": "《古诗十九首》",
    "孔雀东南飞": "汉乐府",
}

MISSING_POEMS = [
    {
        "id": "shanju-qiuming",
        "title": "山居秋暝",
        "author": "王维",
        "dynasty": "唐",
        "form": "五言",
        "group": "诗词曲",
        "order": 9,
        "official": True,
        "volume": "课标诗词曲（课外补充）",
        "recite": "full",
        "badge": "课标",
        "note": "王维“诗中有画”的代表作；颔联、颈联最常考。",
        "fullText": [
            "空山新雨后，天气晚来秋。",
            "明月松间照，清泉石上流。",
            "竹喧归浣女，莲动下渔舟。",
            "随意春芳歇，王孙自可留。",
        ],
        "required": [
            "空山新雨后，天气晚来秋。",
            "明月松间照，清泉石上流。",
            "竹喧归浣女，莲动下渔舟。",
            "随意春芳歇，王孙自可留。",
        ],
        "translation": [
            "空旷的山中刚下过一场雨，傍晚的天气带来秋意。",
            "明月穿过松林洒下清辉，清泉在山石上淙淙流淌。",
            "竹林喧响，是洗衣的女子归来；莲叶摇动，是渔船顺流而下。",
            "任凭春天的花草凋谢，王孙自然可以留在这里。",
        ],
    },
    {
        "id": "chaotianzi-yonglaba",
        "title": "朝天子·咏喇叭",
        "author": "王磐",
        "dynasty": "明",
        "form": "曲",
        "group": "诗词曲",
        "order": 40,
        "official": True,
        "volume": "课标诗词曲（课外补充）",
        "recite": "full",
        "badge": "课标",
        "note": "借喇叭讽刺宦官装腔作势、扰民害民，注意“曲儿小腔儿大”的对比。",
        "fullText": [
            "喇叭，唢呐，曲儿小腔儿大。官船来往乱如麻，全仗你抬声价。",
            "军听了军愁，民听了民怕。哪里去辨甚么真共假？",
            "眼见的吹翻了这家，吹伤了那家，只吹的水尽鹅飞罢！",
        ],
        "required": [
            "喇叭，唢呐，曲儿小腔儿大。官船来往乱如麻，全仗你抬声价。",
            "军听了军愁，民听了民怕。哪里去辨甚么真共假？",
            "眼见的吹翻了这家，吹伤了那家，只吹的水尽鹅飞罢！",
        ],
        "translation": [
            "喇叭啊唢呐，曲子短小，腔调却很大。官船来来往往乱如麻，全靠着你的声音抬高身价。",
            "军人听了军人发愁，百姓听了百姓害怕。到哪里去分辨什么是真什么是假？",
            "眼看着吹垮了这家，吹伤了那家，只吹得水干鹅飞才罢休！",
        ],
    },
]


def norm_text(s):
    """Normalize for containment checks: remove whitespace and punctuation."""
    s = (s or "").strip().lower()
    return re.sub(r"[\s\u3000，。！？；：、,.!?;:'\"“”‘’（）()《》〈〉「」『』【】\[\]—…·\-]", "", s)


def read_translation(poem):
    rel = poem.get("_path", "")
    marker = "/高中/"
    if marker not in rel:
        return []
    path = MD_ROOT / rel.split(marker, 1)[1]
    if not path.exists():
        return []
    text = path.read_text(encoding="utf-8")
    m = re.search(r"## 译文\s*(.*?)(?=\n## |\Z)", text, re.S)
    if not m:
        return []
    return [x.strip() for x in m.group(1).splitlines() if x.strip()]


def clean_translation(s):
    s = (s or "").replace("\ufe0f", "").strip()
    s = re.sub(r"\s+", " ", s)
    return s


def build_chinese():
    raw = json.loads((SRC / "diuci_poems.json").read_text(encoding="utf-8"))
    by_id = {p["id"]: p for p in raw["poems"]}
    units = []
    warnings = []
    auto_trans_count = 0
    extra_by_text = {}
    extra_path = SRC / "chinese_extra_cloze.json"
    if extra_path.exists():
        extra_data = json.loads(extra_path.read_text(encoding="utf-8"))
        extra_by_text = extra_data.get("byText") or {}
    focus_zh = {}
    focus_path = SRC / "focus_sets.json"
    if focus_path.exists():
        focus_all = json.loads(focus_path.read_text(encoding="utf-8"))
        focus_zh = (focus_all.get("subjects") or {}).get("chinese") or {}

    def make_unit(p, is_missing=False):
        nonlocal auto_trans_count
        title = p["title"]
        if is_missing:
            required = list(p.get("required") or [])
            full_text = list(p.get("fullText") or [])
        else:
            required = list(p.get("linesPunct") or [])
            full_text = list(p.get("fullLinesPunct") or [])
        translation = read_translation(p)
        if is_missing:
            translation = list(p.get("translation") or [])
        translation = [clean_translation(x) for x in translation if clean_translation(x)]

        if "official" in p:
            official = bool(p.get("official"))
        else:
            official = p.get("gaokaoNo") is not None
        raw_group = p.get("group") or p.get("gaokaoGroup") or ("教材拓展" if not official else "课标")
        if official and raw_group == "选修":
            # 保留课标选修分类；不据第三方整理断定其绝不考查。
            group = "课标选修"
            scope = "curriculum"
            badge = "课标选修"
        elif official:
            group = raw_group
            scope = "gaokao"
            badge = "优先背记"
        else:
            group = "教材拓展"
            scope = "textbook"
            badge = "教材拓展"

        translation_pairs = []
        seen_orig = set()

        # Auto-align poetry translations. Prose translations are often paragraph-level
        # and are kept as study references only.
        form = str(p.get("form") or "")
        if form != "文言" and translation and len(translation) == len(required):
            for orig, trans in zip(required, translation):
                key = norm_text(orig)
                if key and key not in seen_orig:
                    seen_orig.add(key)
                    translation_pairs.append({
                        "original": orig.strip(),
                        "translation": trans.strip(),
                        "source": "chinese-language-k12 参考译文",
                    })
                    auto_trans_count += 1

        manual = MANUAL_TRANSLATIONS.get(title, [])
        for orig, trans in manual:
            key = norm_text(orig)
            if not key:
                continue
            haystack = norm_text("".join(full_text) + "".join(required))
            if key not in haystack:
                warnings.append("manual translation line not found in %s: %s" % (title, orig[:40]))
                continue
            if key in seen_orig:
                continue
            seen_orig.add(key)
            translation_pairs.append({
                "original": orig.strip(),
                "translation": trans.strip(),
                "source": "人工校对",
            })

        # High-frequency and current-exam focus lines. They are added to the
        # study list only when not already covered by the original required
        # lines; the app uses the focus arrays to tag questions.
        focus_primary = list((focus_zh.get("primaryLines") or {}).get(p["id"], []))
        focus_secondary = list((focus_zh.get("secondaryLines") or {}).get(p["id"], []))
        full_haystack = norm_text("".join(full_text))
        required_keys = [norm_text(x) for x in required]
        for line in focus_primary + focus_secondary:
            key = norm_text(line)
            if not key:
                continue
            if key not in full_haystack:
                warnings.append("focus line not in full text %s: %s" % (title, line[:50]))
                continue
            if any(key in r for r in required_keys):
                continue
            required.append(line)
            required_keys.append(key)

        sents = []
        for line in required:
            for sent in re.split(r"(?<=[。！？])", line):
                sent = sent.strip()
                if sent and len(sent) > 1:
                    sents.append(sent)

        order = p.get("order")
        if order is None:
            order = int(p.get("gaokaoNo") or 0)
        if not official:
            order = 9000 + (int(p.get("gaokaoNo") or 0) if p.get("gaokaoNo") else len(units) + 1)
        if title == "山居秋暝":
            order = 4009
        if title == "朝天子·咏喇叭":
            order = 4040

        tags = []
        for t in (p.get("theme") or []) + (p.get("technique") or []):
            if t and t not in tags:
                tags.append(t)

        note_parts = []
        if p.get("emotion"):
            note_parts.append("情感/主旨：" + p["emotion"])
        if p.get("technique"):
            note_parts.append("手法：" + "、".join(p["technique"]))
        if p.get("textbookStatus"):
            note_parts.append("教材情况：" + p["textbookStatus"])
        if p.get("recite") == "section":
            note_parts.append("本单元是节选/名句背诵范围，先背“必背名句”，再用全文理解上下文。")
        elif p.get("recite") == "full":
            note_parts.append("本单元要求全文背诵。")
        note_parts.append("字词、标点与篇目范围请以所用统编教材为准。")
        focus_errors = list((focus_zh.get("errorChars") or {}).get(p["id"], []))
        if focus_errors:
            note_parts.append("易错字提示：" + "、".join(focus_errors))

        extra_quizzes = []
        haystack = norm_text("".join(full_text) + "".join(required))
        for q in extra_by_text.get(p["id"], []):
            prompt = (q.get("prompt") or "").rstrip()
            answer = q.get("answer") or ""
            if not prompt or not answer:
                continue
            if norm_text(answer) not in haystack:
                warnings.append("extra Chinese cloze answer not found in %s: %s" % (title, answer[:40]))
                continue
            if "____" not in prompt:
                prompt = prompt + " ____"
            extra_quizzes.append({
                "prompt": prompt,
                "answer": answer,
                "accept": q.get("accept") or [answer],
                "normalize": q.get("normalize") or "zh",
                "explain": q.get("explain") or "",
                "source": q.get("source") or "公开教辅理解性默写（重新组织）",
            })

        return {
            "id": p["id"],
            "title": title,
            "subtitle": "%s · %s" % (AUTHOR_OVERRIDES.get(title, p.get("author") or "佚名"), p.get("dynasty") or ""),
            "author": AUTHOR_OVERRIDES.get(title, p.get("author") or "佚名"),
            "dynasty": p.get("dynasty") or "",
            "form": form,
            "group": group,
            "order": order,
            "official": official,
            "scope": scope,
            "badge": badge,
            "volume": p.get("volume") or "",
            "recite": p.get("recite") or "section",
            "textbookStatus": p.get("textbookStatus") or "",
            "tags": tags,
            "fullText": [x.strip() for x in full_text if x.strip()],
            "required": [x.strip() for x in required if x.strip()],
            "sentences": sents,
            "translation": translation,
            "translationPairs": translation_pairs,
            "extraQuizzes": extra_quizzes,
            "focusPrimary": focus_primary,
            "focusSecondary": focus_secondary,
            "focusErrorChars": focus_errors,
            "note": "；".join(note_parts),
            "source": "chinese-language-k12 / 统编教材与课标核对",
        }

    group_priority = {"必修": 1, "选择性必修": 2, "选修": 3, "诗词曲": 4, "教材拓展": 5}
    records = []
    for pid in raw["byGrade"]["高中-"]:
        p = by_id[pid]
        u = make_unit(p)
        # numeric order so the whole official 72 list appears before textbook extras
        if u["official"]:
            if p.get("gaokaoGroup") == "诗词曲":
                u["order"] = 4000 + int(p.get("gaokaoNo") or 0)
            elif p.get("gaokaoGroup") == "必修":
                u["order"] = 1000 + int(p.get("gaokaoNo") or 0)
            elif p.get("gaokaoGroup") == "选择性必修":
                u["order"] = 2000 + int(p.get("gaokaoNo") or 0)
            elif p.get("gaokaoGroup") == "选修":
                # 高考 60 篇之外的选修 12 篇排在诗词曲之后，便于按考试范围优先展示。
                u["order"] = 4500 + int(p.get("gaokaoNo") or 0)
        else:
            u["order"] = 5000 + len(u["fullText"])
        records.append(u)
    for p in MISSING_POEMS:
        u = make_unit(p, is_missing=True)
        u["order"] = 4000 + int(p["order"])
        records.append(u)
    records.sort(key=lambda x: (x["order"], x["title"]))
    official = [r for r in records if r["official"]]
    extra = [r for r in records if not r["official"]]
    for idx, record in enumerate(records):
        record["sequence"] = idx + 1

    wrapped = []
    for rec in records:
        item = {
            "id": rec["id"],
            "title": rec["title"],
            "subtitle": rec["subtitle"],
            "author": rec["author"],
            "dynasty": rec["dynasty"],
            "volume": rec["volume"],
            "recite": rec["recite"],
            "tags": rec["tags"],
            "fullText": rec["fullText"],
            "required": rec["required"],
            "translation": rec["translation"],
            "translationPairs": rec["translationPairs"],
            "extraQuizzes": rec.get("extraQuizzes") or [],
            "focusPrimary": rec.get("focusPrimary") or [],
            "focusSecondary": rec.get("focusSecondary") or [],
            "focusErrorChars": rec.get("focusErrorChars") or [],
            "note": rec["note"],
            "source": rec["source"],
        }
        wrapped.append({
            "id": rec["id"],
            "name": rec["title"],
            "title": rec["title"],
            "subtitle": rec["subtitle"],
            "group": rec["group"],
            "order": rec["order"],
            "badge": rec["badge"],
            "official": rec["official"],
            "scope": rec["scope"],
            "volume": rec["volume"],
            "recite": rec["recite"],
            "desc": ("课标要求：" if rec["official"] else "教材拓展：") + ("全文背诵" if rec["recite"] == "full" else "节选/名句背诵") + " · 共 " + str(len(rec["required"])) + " 个必背句段",
            "source": rec["source"],
            "items": [item],
        })
    records = wrapped

    meta = {
        "officialCount": len(official),
        "gaokaoCount": sum(1 for u in records if u.get("scope") == "gaokao"),
        "curriculumCount": sum(1 for u in records if u.get("scope") == "curriculum"),
        "textbookCount": sum(1 for u in records if u.get("scope") == "textbook"),
        "extraCount": len(extra),
        "total": len(records),
        "autoTranslationPairs": auto_trans_count,
        "manualTranslationPairs": sum(1 for u in records for it in u["items"] for p in it["translationPairs"] if p["source"] == "人工校对"),
        "extraClozeCount": sum(len(it.get("extraQuizzes") or []) for u in records for it in u["items"]),
    }
    warnings_path = ROOT / "data" / "build-warnings.txt"
    warnings_path.write_text("\n".join(warnings), encoding="utf-8")
    return records, meta, warnings


def merge_english():
    raw = json.loads((SRC / "english_highschool_6008.json").read_text(encoding="utf-8"))
    merged = OrderedDict()
    for entry in raw:
        word = entry.get("word", "").strip()
        if not word:
            continue
        key = word.lower()
        if key not in merged:
            merged[key] = {
                "word": word,
                "translations": [],
                "phrases": [],
                "_tkeys": set(),
                "_pkeys": set(),
            }
        m = merged[key]
        for t in entry.get("translations") or []:
            trans = clean_translation(t.get("translation", ""))
            typ = clean_translation(t.get("type", ""))
            if not trans:
                continue
            tk = (typ.lower(), trans.lower())
            if tk not in m["_tkeys"] and len(m["translations"]) < 4:
                m["_tkeys"].add(tk)
                m["translations"].append({"type": typ, "translation": trans})
        for p in entry.get("phrases") or []:
            phrase = clean_translation(p.get("phrase", ""))
            trans = clean_translation(p.get("translation", ""))
            if not phrase or not trans:
                continue
            pk = phrase.lower()
            if pk not in m["_pkeys"] and len(m["phrases"]) < 4:
                m["_pkeys"].add(pk)
                m["phrases"].append({"phrase": phrase, "translation": trans})

    # Clean dictionary-style noise: proper-name senses and abbreviation senses
    # should not dominate an exam meaning prompt.
    special = {
        "a": [{"type": "art", "translation": "一（个、件……）；每一（个）"}],
        "an": [{"type": "art", "translation": "一（个、件……）（用于以元音音素开头的词前）"}],
        "am": [{"type": "v", "translation": "是（be 的第一人称单数现在时）"}],
        "can": [
            {"type": "modal", "translation": "能；会；可以"},
            {"type": "n", "translation": "罐头；罐子"},
        ],
        "the": [{"type": "art", "translation": "这（那）个；这（那）些（定冠词）"}],
    }
    for key in special:
        if key not in merged:
            merged[key] = {"word": key, "translations": [], "phrases": [], "_tkeys": set(), "_pkeys": set()}

    words = []
    for key, m in merged.items():
        raw_trans = m["translations"]
        cleaned = [t for t in raw_trans if "人名" not in t["translation"] and "地名" not in t["translation"]]
        if not cleaned:
            cleaned = raw_trans
        if any(t["type"].lower() != "abbr" for t in cleaned):
            cleaned = [t for t in cleaned if t["type"].lower() != "abbr"]
        if key in special:
            cleaned = special[key]
        if not cleaned:
            continue
        words.append({
            "id": "enw|" + key,
            "word": m["word"],
            "translations": cleaned[:4],
            "phrases": m["phrases"],
            "title": m["word"],
            "sortKey": key,
        })
    words.sort(key=lambda x: x["sortKey"])
    return words


def english_group(letter):
    letter = letter.upper()
    ranges = [
        ("A", "C", "A–C"), ("D", "F", "D–F"), ("G", "I", "G–I"),
        ("J", "L", "J–L"), ("M", "O", "M–O"), ("P", "R", "P–R"),
        ("S", "U", "S–U"), ("V", "Z", "V–Z"),
    ]
    for a, b, label in ranges:
        if a <= letter <= b:
            return label
    return "其他"


def build_english(words):
    units = []
    chunk = 60
    for idx in range(0, len(words), chunk):
        part = words[idx:idx + chunk]
        letter = part[0]["word"][0].upper()
        group = english_group(letter)
        unit_no = idx // chunk + 1
        units.append({
            "id": "enw-u%03d" % unit_no,
            "name": "词汇 %03d–%03d" % (idx + 1, idx + len(part)),
            "subtitle": "首字母 " + group,
            "group": group,
            "order": 1000 + unit_no,
            "badge": "词汇",
            "desc": "本组 60 词，按字母顺序排列。先看词义与短语，再遮住释义回忆；也可切换到NGSL通用词频分组。",
            "source": "KyleBing/english-vocabulary 高中词库（去重合并）",
            "items": [{
                "id": w["id"],
                "word": w["word"],
                "title": w["word"],
                "translations": w["translations"],
                "phrases": w["phrases"],
                "tags": ["词汇"],
                "note": "点击单词可听发音；检测时可选中译英、英译中或听音拼写。",
                "source": "高中英语拓展词库（含教材与高考拓展）",
            } for w in part],
            "preview": " · ".join(w["word"] for w in part[:4]),
        })
    return units, len(words)


def load_english_pronunciations():
    """Load locally bundled English IPA and per-word supplemental source tags."""
    path = SRC / "english_pronunciations.json"
    if not path.exists():
        return {}, {}
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    pronunciations = {str(word).lower(): ipa for word, ipa in (data.get("pronunciations") or {}).items() if ipa}
    sources = {str(word).lower(): tag for word, tag in (data.get("pronunciationSources") or {}).items()}
    return pronunciations, sources


def load_ngsl_frequency_ranks():
    """Load official NGSL 1.2 rank and teaching-form files shipped locally."""
    stats_path = SRC / "ngsl_12_stats.csv"
    forms_path = SRC / "ngsl_12_lemmatized_for_teaching.csv"
    if not stats_path.exists() or not forms_path.exists():
        return {}
    rank_by_lemma = {}
    with stats_path.open("r", encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            lemma = (row.get("Lemma") or "").strip().lower()
            try:
                rank = int(row.get("SFI Rank") or "")
            except ValueError:
                continue
            if lemma and (lemma not in rank_by_lemma or rank < rank_by_lemma[lemma]):
                rank_by_lemma[lemma] = rank
    rank_by_form = {}
    with forms_path.open("r", encoding="utf-8-sig", newline="") as f:
        for row in csv.reader(f):
            parts = [x.strip().lower() for x in row if x.strip()]
            if not parts or parts[0].startswith("##"):
                continue
            # The first token is the teaching headword; other cells are forms.
            rank = rank_by_lemma.get(parts[0])
            if rank is None:
                continue
            for form in parts:
                old = rank_by_form.get(form)
                if old is None or rank < old:
                    rank_by_form[form] = rank
    return rank_by_form


def build_english_frequency_units(word_units, rank_by_form):
    """Create a second, non-destructive NGSL-rank view of the same stable items."""
    bands = [
        ("ngsl-core", "NGSL核心常用", 1, 1000),
        ("ngsl-common", "NGSL常用", 1001, 2000),
        ("ngsl-extended", "NGSL进阶常用", 2001, 2809),
        ("ngsl-outside", "词库补充（NGSL未覆盖）", None, None),
    ]
    grouped = {key: [] for key, _label, _lo, _hi in bands}
    for unit in word_units:
        if not unit.get("id", "").startswith("enw-u"):
            continue
        for item in unit.get("items") or []:
            rank = rank_by_form.get((item.get("word") or "").lower())
            item["frequencyRank"] = rank
            if rank is None:
                key = "ngsl-outside"
            elif rank <= 1000:
                key = "ngsl-core"
            elif rank <= 2000:
                key = "ngsl-common"
            else:
                key = "ngsl-extended"
            item["frequencyBand"] = key
            grouped[key].append((rank if rank is not None else 999999, item))

    frequency_units = []
    counts = {}
    unit_chunk = 60
    labels = {key: label for key, label, _lo, _hi in bands}
    ranges = {key: (lo, hi) for key, _label, lo, hi in bands}
    for key, label, _lo, _hi in bands:
        entries = grouped[key]
        entries.sort(key=lambda x: (x[0], (x[1].get("word") or "").lower()))
        counts[key] = len(entries)
        for idx in range(0, len(entries), unit_chunk):
            part = [item for _rank, item in entries[idx:idx + unit_chunk]]
            n = idx // unit_chunk + 1
            lo, hi = ranges[key]
            subtitle = ("NGSL rank %d–%d · 通用英语语料" % (lo, hi)) if lo is not None else "未匹配NGSL 1.2 · 词库补充"
            name = "%s %02d" % (label, n)
            frequency_units.append({
                "id": "enf-%s-%03d" % (key, n),
                "name": name,
                "title": name,
                "subtitle": subtitle,
                "group": key,
                "frequencyGroup": key,
                "order": 4000 + len(frequency_units),
                "badge": "通用词频" if key != "ngsl-outside" else "词库补充",
                "desc": ("按NGSL 1.2的一般英语词频排名整理；本组不代表中国高考或陕西命题频次。" if key != "ngsl-outside" else "这些词未匹配到NGSL 1.2词表，不表示它们不常用或不重要；其中可能有课程/学科词和词库补充词。"),
                "source": "New General Service List (NGSL) 1.2 · CC BY-SA 4.0；本地合并匹配",
                "itemIds": [item.get("id") for item in part],
                "preview": " · ".join((item.get("word") or "") for item in part[:4]),
            })
    return frequency_units, counts


def load_draft(name, prefix, subject_id, subject_name):
    path = SRC / name
    if not path.exists():
        return [], {"missing": True, "items": 0, "questions": 0}
    data = json.loads(path.read_text(encoding="utf-8"))
    return load_draft_data(data, prefix, subject_id, subject_name)


def load_draft_data(data, prefix, subject_id, subject_name):
    units = []
    item_count = 0
    q_count = 0
    seen_item_ids = set()
    seen_q_ids = set()
    for u_idx, u in enumerate(data.get("units") or []):
        unit = {
            "id": u.get("id") or "%s-u%02d" % (prefix, u_idx + 1),
            "name": u.get("name") or "未命名单元",
            "subtitle": "",
            "group": u.get("group") or "专项",
            "order": u.get("order") or (u_idx + 1),
            "badge": "专项" if subject_id == "english" else "",
            "desc": u.get("desc") or "",
            "source": u.get("source") or subject_name,
            "items": [],
        }
        for i_idx, item in enumerate(u.get("items") or []):
            iid = item.get("id") or "%s-i%02d" % (unit["id"], i_idx + 1)
            if iid in seen_item_ids:
                iid = "%s-%d" % (iid, i_idx + 1)
            seen_item_ids.add(iid)
            qs = []
            for q_idx, q in enumerate(item.get("quizzes") or []):
                kind = q.get("kind") or "self"
                if kind not in ("fixed", "self"):
                    kind = "self"
                qid = q.get("id") or "%s-q%02d" % (iid, q_idx + 1)
                if qid in seen_q_ids:
                    qid = "%s-%d" % (qid, q_idx + 1)
                seen_q_ids.add(qid)
                qq = {
                    "id": qid,
                    "kind": kind,
                    "prompt": q.get("prompt") or "",
                    "answer": q.get("answer") or "",
                    "explain": q.get("explain") or q.get("explanation") or "",
                    "source": q.get("source") or item.get("source") or unit["source"],
                    "label": q.get("label") or "",
                }
                if kind == "fixed":
                    qq["accept"] = q.get("accept") or []
                    qq["normalize"] = q.get("normalize") or "zh"
                qq["subtype"] = q.get("subtype") or ""
                if q.get("tts"):
                    qq["tts"] = q["tts"]
                    qq["ttsText"] = q.get("ttsText") or q.get("tts")
                qs.append(qq)
            if not qs:
                raise ValueError("item without quiz: %s / %s" % (unit["id"], iid))
            unit["items"].append({
                "id": iid,
                "title": item.get("title") or "未命名条目",
                "tags": item.get("tags") or [],
                "study": [s for s in (item.get("study") or []) if str(s).strip()],
                "note": item.get("note") or "",
                "source": item.get("source") or unit["source"],
                "quizzes": qs,
            })
            item_count += 1
            q_count += len(qs)
        if not unit["items"]:
            raise ValueError("unit without items: " + unit["id"])
        units.append(unit)
    units.sort(key=lambda u: u["order"])
    return units, {"missing": False, "items": item_count, "questions": q_count}


def _question_key(prompt, answer):
    return (re.sub(r"_+", "", norm_text(prompt or "")), norm_text(answer or ""))


def _is_short_blank_answer(answer):
    if not answer:
        return False
    if len(answer) > 16:
        return False
    return re.search(r"[，。；：、\n\r]", answer) is None


def _is_equation_question(q):
    prompt = q.get("prompt") or ""
    label = q.get("label") or ""
    return q.get("kind") == "fixed" and (
        "方程式" in prompt or "电极反应" in prompt or "方程式" in label or "电极反应" in label
    )


def transform_chem_bio(units, subject_id, blank_filename):
    """Replace chemistry/biology quizzes with short blanks (+ chemistry equations)."""
    blank_path = SRC / blank_filename
    blank_map = {}
    if blank_path.exists():
        blank_data = json.loads(blank_path.read_text(encoding="utf-8"))
        blank_map = blank_data.get("items") or {}

    short_total = 0
    equation_total = 0
    missing = []
    for unit in units:
        for item in unit["items"]:
            key_blanks = []
            equations = []
            seen = set()

            # 1) Convert existing short-answer fixed questions into one-blank questions.
            for q in item.get("quizzes") or []:
                answer = q.get("answer") or ""
                if _is_equation_question(q):
                    equations.append({
                        "prompt": q.get("prompt") or "",
                        "answer": answer,
                        "accept": q.get("accept") or [answer],
                        "normalize": "chem",
                        "explain": q.get("explain") or "",
                        "source": q.get("source") or item.get("source") or unit.get("source") or "",
                        "label": "方程式默写",
                        "subtype": "equation_write",
                    })
                elif q.get("kind") == "fixed" and _is_short_blank_answer(answer):
                    prompt = (q.get("prompt") or "").rstrip()
                    if "____" not in prompt:
                        prompt = prompt + " ____"
                    key = _question_key(prompt, answer)
                    if key in seen:
                        continue
                    seen.add(key)
                    key_blanks.append({
                        "prompt": prompt,
                        "answer": answer,
                        "accept": q.get("accept") or [answer],
                        "normalize": q.get("normalize") or "zh",
                        "explain": q.get("explain") or "",
                        "source": q.get("source") or item.get("source") or unit.get("source") or "",
                        "label": "短空",
                        "subtype": "key_blank",
                    })

            # 2) Add blanks written from public study guides.
            for b in blank_map.get(item["id"], []):
                prompt = (b.get("prompt") or "").rstrip()
                answer = b.get("answer") or ""
                if not prompt or not answer:
                    continue
                if "____" not in prompt:
                    prompt = prompt + " ____"
                key = _question_key(prompt, answer)
                if key in seen:
                    continue
                seen.add(key)
                key_blanks.append({
                    "prompt": prompt,
                    "answer": answer,
                    "accept": b.get("accept") or [answer],
                    "normalize": b.get("normalize") or "zh",
                    "explain": b.get("explain") or "",
                    "source": b.get("source") or item.get("source") or unit.get("source") or "",
                    "label": "短空",
                    "subtype": "key_blank",
                })

            # 3) Stable ids; every item must have at least one short blank.
            final = []
            for idx, q in enumerate(key_blanks, 1):
                q = dict(q)
                q["id"] = item["id"] + "|kb|" + str(idx)
                q["kind"] = "fixed"
                final.append(q)
            for idx, q in enumerate(equations, 1):
                q = dict(q)
                q["id"] = item["id"] + "|eq|" + str(idx)
                q["kind"] = "fixed"
                final.append(q)

            if not key_blanks:
                missing.append(item["id"])
            item["quizzes"] = final
            short_total += len(key_blanks)
            equation_total += len(equations)

    if missing:
        raise ValueError("%s items without short blank: %s" % (subject_id, ", ".join(missing[:30])))

    return units, {
        "shortBlanks": short_total,
        "equations": equation_total,
        "questions": short_total + equation_total,
        "missingBlankItems": len(missing),
    }


def main():
    if not OUT.parent.exists():
        OUT.parent.mkdir(parents=True, exist_ok=True)
    (ROOT / "data").mkdir(parents=True, exist_ok=True)

    focus_data = {}
    focus_path = SRC / "focus_sets.json"
    if focus_path.exists():
        focus_data = json.loads(focus_path.read_text(encoding="utf-8"))

    memory_payloads = {}
    for fname in ["memory_chinese.json", "memory_english.json", "memory_sciences.json"]:
        mp = SRC / fname
        if mp.exists():
            memory_payloads[fname] = json.loads(mp.read_text(encoding="utf-8"))

    chinese_units, chinese_meta, warnings = build_chinese()
    english_words = merge_english()
    english_word_units, word_count = build_english(english_words)

    extra_en_units, extra_en_meta = load_draft(
        "english_extra_draft.json", "enx", "english", "高中英语语法与写作专项"
    )
    wf_path = SRC / "english_wordformation.json"
    if wf_path.exists():
        wf_raw = json.loads(wf_path.read_text(encoding="utf-8"))
        if "unit" in wf_raw:
            wf_raw = {"units": [wf_raw["unit"]], "sources": wf_raw.get("sources") or []}
        wf_units, wf_meta = load_draft_data(wf_raw, "enx", "english", "高中英语词形转换短空")
        extra_en_units.extend(wf_units)
    extra_en_items = sum(len(u.get("items") or []) for u in extra_en_units)
    ngsl_rank_by_form = load_ngsl_frequency_ranks()
    english_frequency_units, english_frequency_counts = build_english_frequency_units(english_word_units, ngsl_rank_by_form)

    chem_units, chem_old_meta = load_draft(
        "chemistry_draft.json", "chem", "chemistry", "人教版高中化学核心知识"
    )
    chem_units, chem_counts = transform_chem_bio(chem_units, "chemistry", "chemistry_blanks.json")
    chem_meta = dict(chem_old_meta)
    chem_meta.update(chem_counts)

    bio_units, bio_old_meta = load_draft(
        "biology_draft.json", "bio", "biology", "人教版高中生物学核心知识"
    )
    bio_units, bio_counts = transform_chem_bio(bio_units, "biology", "biology_blanks.json")
    bio_meta = dict(bio_old_meta)
    bio_meta.update(bio_counts)

    # English subject: specials first, then vocabulary units.
    for i, u in enumerate(extra_en_units):
        u["order"] = i + 1
        u["group"] = "专项"
    english_units = extra_en_units + english_word_units
    english_pronunciations, pronunciation_sources = load_english_pronunciations()
    pronounced_words = set()
    for unit in english_units:
        for item in unit.get("items") or []:
            word = (item.get("word") or "").lower()
            if not word:
                continue
            phonetic = english_pronunciations.get(word)
            item["phonetic"] = phonetic or ""
            item["phoneticDialect"] = "General American / IPA source variant"
            item["phoneticSource"] = pronunciation_sources.get(word, "ipa-dict en_US") if phonetic else ""
            if phonetic and unit.get("id", "").startswith("enw-u"):
                pronounced_words.add(word)
    pronunciation_count = len(pronounced_words)
    english_pronunciation_missing = max(0, word_count - pronunciation_count)

    subjects = [
        {
            "id": "chinese",
            "name": "语文",
            "short": "文",
            "tagline": "古诗文 · 优先背记与理解默写",
            "description": "以课标推荐篇目和常见复习资料整理优先背记组，兼顾原文、情境和易错字。优先组是学习安排，不是官方押题清单；开放性默写也要积累课内外名句，具体范围以当年要求和学校教材为准。",
            "textbook": "统编语文教材（以学校实际使用版本为准）",
            "color": "#c2553f",
            "soft": "#fbede8",
            "units": chinese_units,
            "meta": {
                "officialCount": chinese_meta["officialCount"],
                "gaokaoCount": chinese_meta.get("gaokaoCount", 60),
                "curriculumCount": chinese_meta.get("curriculumCount", 12),
                "textbookCount": chinese_meta.get("textbookCount", 13),
                "extraCount": chinese_meta["extraCount"],
                "totalUnits": len(chinese_units),
                "translationPairs": chinese_meta["autoTranslationPairs"] + chinese_meta["manualTranslationPairs"],
                "extraClozeCount": chinese_meta.get("extraClozeCount", 0),
            },
        },
        {
            "id": "english",
            "name": "英语",
            "short": "EN",
            "tagline": "高中词汇 · 中译英 / 英译中 / 听音拼写",
            "description": "%d 个去重后的高中英语词条，保留字母顺序学习单元，并新增NGSL 1.2通用英语词频分组；该排序不是高考/陕西考频。另配不规则动词、短语、语法、写作与词形专项。" % word_count,
            "textbook": "人教版（汉中、商洛使用外研社）",
            "color": "#3f5fa6",
            "soft": "#ecf1fc",
            "units": english_units,
            "frequencyUnits": english_frequency_units,
            "frequencyCounts": english_frequency_counts,
            "meta": {
                "wordCount": word_count,
                "extraUnitCount": len(extra_en_units),
                "totalUnits": len(english_units),
                "extraItems": extra_en_items,
                "phoneticCount": pronunciation_count,
                "phoneticMissing": english_pronunciation_missing,
                "phoneticCoverage": round(100 * pronunciation_count / max(1, word_count), 1),
                "frequencyUnitCount": len(english_frequency_units),
                "frequencyCounts": english_frequency_counts,
            },
        },
        {
            "id": "chemistry",
            "name": "化学",
            "short": "化",
            "tagline": "短空关键词 · 方程式单独默写",
            "description": "按人教版必修第一、二册和选择性必修1—3整理。检测以短空为主：每题只填一个关键空，考概念、现象、结论、关键产物和条件；完整化学方程式作为“方程式默写”专项单独练习。陕西大部分地区使用人教版，渭南使用鲁科版。",
            "textbook": "人教版（渭南使用鲁科版）",
            "color": "#1f7d6d",
            "soft": "#e7f5f1",
            "units": chem_units,
            "meta": {
                "totalUnits": len(chem_units),
                "items": chem_meta["items"],
                "questions": chem_meta["questions"],
                "shortBlanks": chem_meta.get("shortBlanks", 0),
                "equations": chem_meta.get("equations", 0),
                "missingDraft": chem_meta.get("missing", False),
            },
        },
        {
            "id": "biology",
            "name": "生物",
            "short": "生",
            "tagline": "关键结论 · 短空关键词",
            "description": "按人教版必修1、2和选择性必修1—3整理：细胞、代谢、遗传、稳态、生态与生物技术。陕西全省选用人教版。检测全部采用短空：每题只填一个关键空，聚焦教材结论和高频考点。",
            "textbook": "参考2021年陕西拟选用结果，以学校现用教材为准", 
            "color": "#56852f",
            "soft": "#eef6e4",
            "units": bio_units,
            "meta": {
                "totalUnits": len(bio_units),
                "items": bio_meta["items"],
                "questions": bio_meta["questions"],
                "shortBlanks": bio_meta.get("shortBlanks", 0),
                "equations": 0,
                "missingDraft": bio_meta.get("missing", False),
            },
        },
    ]

    # Add concise, context-based memory cards to the existing units. They are
    # supplemental retrieval practice; all original unit/item/question IDs remain intact.
    chinese_cards = memory_payloads.get("memory_chinese.json", {}).get("cards") or []
    chinese_by_item = {}
    for card in chinese_cards:
        chinese_by_item.setdefault(card.get("unitId"), []).append(card)
    for unit in chinese_units:
        for item in unit.get("items") or []:
            item["memoryCards"] = chinese_by_item.get(item.get("id"), [])

    english_cards = memory_payloads.get("memory_english.json", {}).get("cards") or []
    english_by_unit = {}
    for card in english_cards:
        english_by_unit.setdefault(card.get("unitId"), []).append(card)
    for unit in english_units:
        unit["memoryCards"] = english_by_unit.get(unit.get("id"), [])

    science_subjects = memory_payloads.get("memory_sciences.json", {}).get("subjects") or {}
    for sid, cards in science_subjects.items():
        subject = next((s for s in subjects if s.get("id") == sid), None)
        if not subject:
            raise ValueError("memory cards refer to unknown subject: " + sid)
        by_unit = {}
        for card in cards:
            by_unit.setdefault(card.get("unitId"), []).append(card)
        for unit in subject.get("units") or []:
            unit["memoryCards"] = by_unit.get(unit.get("id"), [])

    def _memory_question_count(subject):
        sid = subject.get("id")
        total = 0
        for unit in subject.get("units") or []:
            total += len(unit.get("memoryCards") or [])
            for item in unit.get("items") or []:
                total += len(item.get("memoryCards") or [])
                if sid == "chinese":
                    pair_set = set()
                    for line in item.get("required") or []:
                        chunks = [x.strip(" \\t\\r\\n\\u3000\\\"'“”‘’「」『』") for x in re.split(r"[，。；：！？,;:!?]", line)]
                        chunks = [x for x in chunks if len(x) >= 1]
                        for i in range(len(chunks) - 1):
                            a = norm_text(chunks[i])
                            b = norm_text(chunks[i + 1])
                            if a and b and a != b:
                                pair_set.add((a, b))
                    total += 2 * len(pair_set)
                    total += 2 * len(item.get("translationPairs") or [])
                    total += len(item.get("extraQuizzes") or [])
                elif sid == "english" and item.get("word"):
                    total += 3
                else:
                    total += len(item.get("quizzes") or [])
        return total

    for subject in subjects:
        meta = subject.setdefault("meta", {})
        meta["memoryCards"] = sum(
            len(u.get("memoryCards") or []) + sum(len(it.get("memoryCards") or []) for it in (u.get("items") or []))
            for u in (subject.get("units") or [])
        )
        meta["questions"] = _memory_question_count(subject)

    all_sources = list(SOURCES)
    seen_urls = set((s.get("url") or "") for s in all_sources)
    for fname, use in [
        ("chemistry_blanks.json", "化学短空命题参考"),
        ("biology_blanks.json", "生物短空命题参考"),
        ("english_wordformation.json", "英语词形转换"),
        ("chinese_extra_cloze.json", "语文理解性默写"),
    ]:
        sp = SRC / fname
        if not sp.exists():
            continue
        try:
            sd = json.loads(sp.read_text(encoding="utf-8"))
        except Exception:
            continue
        for s in sd.get("sources") or []:
            url = s.get("url") or ""
            if not url or url in seen_urls:
                continue
            seen_urls.add(url)
            all_sources.append({
                "name": s.get("name") or "公开教辅参考资料",
                "org": s.get("org") or "",
                "url": url,
                "license": "公开教辅/资料预览，仅用于参考命题角度；题目已重新表述",
                "use": use,
            })

    for s in [
        {"name": "陕西省普通高中新课程新教材拟选用结果公示（2021）", "url": "https://jyt.shaanxi.gov.cn/index/ztzl/wq/2024/gggsygd/202107/t20210713_3419232.html"},
        {"name": "陕西省普通高中新课程新教材实施意见（2021）", "url": "https://jyt.shaanxi.gov.cn/gk/zc/gfxwj_20255/gfxwj_20254/202112/t20211220_3415979.html"},
        {"name": "2025年陕西省普通高校招生考试和录取工作实施方案解读", "url": "https://www.sneea.cn/info/1027/15653.htm"},
        {"name": "陕西省普通高中学业水平选择性考试试卷结构（2024）", "url": "https://www.sneac.com/info/1363/17914.htm"},
        {"name": "陕西省普通高中学业水平考试实施办法（2022修订）·考试范围", "url": "https://jyt.shaanxi.gov.cn/gk/zc/gfxwj_20255/gfxwj_20254/202301/t20230103_3416214.html"},
        {"name": "教育部：2020年起取消高考考试大纲，依据课程标准命题", "url": "http://www.moe.gov.cn/jyb_xxgk/xxgk_jyta/jyta_zgs/202209/t20220923_664071.html"},
        {"name": "普通高中语文课程标准2025年修订文件检索页（岭南大学图书馆）", "url": "https://lib.lingnan.edu.cn/html/identify/zxxkcbzdzb.html"},
        {"name": "陕西省教育科学研究院·新版课程标准解读", "url": "http://jky.sneducloud.com/webArticleAction/toNewsListPage.jhtml?page=1&webArticle.type=lm0404"},
        {"name": "2026年高考语文全国卷创新试题及解析（教育部教育考试院）", "url": "https://www.eol.cn/news/yaowen/202606/t20260607_2742022_9.shtml"},
        {"name": "2025年高考语文全国Ⅱ卷试题评析（教育部教育考试院）", "url": "http://m.jyb.cn/rmtzcg/xwy/wzxw/202506/t20250607_2111354541_wap.html"},
        {"name": "国家中小学智慧教育平台", "url": "https://basic.smartedu.cn/"},
    ]:
        if s["url"] in seen_urls:
            continue
        seen_urls.add(s["url"])
        all_sources.append({
            "name": s["name"],
            "org": "陕西省教育厅 / 陕西省教育考试院",
            "url": s["url"],
            "license": "陕西官方政策、教材选用与考试文件",
            "use": "陕西新高考教材版本、3+1+2 与选考科目范围",
        })

    for s in focus_data.get("sources") or []:
        url = s.get("url") or ""
        if not url or url in seen_urls:
            continue
        seen_urls.add(url)
        all_sources.append({
            "name": s.get("name") or "公开题型/学习方法参考",
            "org": "公开教辅/教研资料",
            "url": url,
            "license": "公开资料，仅用于对照题型或教学方法；卡片和解释由本项目重新编写",
            "use": "题型/教学参考", 
        })

    for payload in memory_payloads.values():
        collections = (payload.get("cards") or []) if "cards" in payload else [
            card for cards in (payload.get("subjects") or {}).values() for card in cards
        ]
        for card in collections:
            url = card.get("url") or ""
            if not url or url in seen_urls:
                continue
            seen_urls.add(url)
            all_sources.append({
                "name": card.get("source") or "学习卡参考资料",
                "org": "教育部/人民教育出版社/公开教学参考",
                "url": url,
                "license": "仅用于核对知识点；卡片题干、解释和辨析为重新编写",
                "use": "高频记忆卡与易混辨析",
            })

    bank = {
        "meta": {
            "title": "高考背记站",
            "version": "2.3.0",
            "builtAt": "2026-12-21",
            "storageDir": "local-runtime",
            "region": "陕西",
            "chineseWarnings": warnings,
            "counts": {
                "chinese": len(chinese_units),
                "chineseGaokao": chinese_meta.get("gaokaoCount", 60),
                "chineseCurriculum": chinese_meta.get("curriculumCount", 12),
                "chineseTextbookExtra": chinese_meta.get("textbookCount", 13),
                "chineseExtraCloze": chinese_meta.get("extraClozeCount", 0),
                "englishWords": word_count,
                "englishUnits": len(english_units),
                "englishFrequencyUnits": len(english_frequency_units),
                "englishPronunciations": pronunciation_count,
                "chemistry": len(chem_units),
                "chemistryShortBlanks": chem_meta.get("shortBlanks", 0),
                "chemistryEquations": chem_meta.get("equations", 0),
                "biology": len(bio_units),
                "biologyShortBlanks": bio_meta.get("shortBlanks", 0),
                "memoryCards": sum(s.get("meta", {}).get("memoryCards", 0) for s in subjects),
                "totalQuestions": sum(s.get("meta", {}).get("questions", 0) for s in subjects),
            },
        },
        "regionInfo": {
            "region": "陕西",
            "examMode": "3+1+2（2025年起）",
            "chineseExamScope": "古诗文复习优先组：60篇",
            "chineseScopeNote": "60篇是按课标分组整理的优先背记组（文言文必修10+选择性必修10+诗词曲40），不是单独发布的陕西排他性必考目录。课标另列选修12篇及教材拓展13篇。高考依据课程标准命题，也可能有开放作答；请结合教材、当年要求和课内外积累。",
            "electiveExam": "陕西选择性考试范围为必修+选择性必修；化学、生物学闭卷笔试75分钟、卷面100分，再选科目实行等级赋分。", 
            "textbooks": [
                {"subject": "语文", "version": "统编版", "publisher": "人民教育出版社", "note": "全省统一"},
                {"subject": "英语", "version": "人教版", "publisher": "人民教育出版社", "note": "汉中、商洛使用外研社"},
                {"subject": "化学", "version": "人教版", "publisher": "人民教育出版社", "note": "渭南使用山东科学技术出版社（鲁科版）"},
                {"subject": "生物学", "version": "人教版", "publisher": "人民教育出版社", "note": "全省统一"}
            ],
            "verifiedAt": "2026-12-21",
            "sources": [
                {"name": "陕西省普通高中新课程新教材拟选用结果公示（2021）", "url": "https://jyt.shaanxi.gov.cn/index/ztzl/wq/2024/gggsygd/202107/t20210713_3419232.html"},
                {"name": "陕西省普通高中新课程新教材实施意见（2021）", "url": "https://jyt.shaanxi.gov.cn/gk/zc/gfxwj_20255/gfxwj_20254/202112/t20211220_3415979.html"},
                {"name": "陕西省普通高中学业水平考试实施办法（2022修订）·考试范围", "url": "https://jyt.shaanxi.gov.cn/gk/zc/gfxwj_20255/gfxwj_20254/202301/t20230103_3416214.html"},
                {"name": "2025年陕西省普通高校招生考试和录取工作实施方案解读", "url": "https://www.sneea.cn/info/1027/15653.htm"},
                {"name": "陕西省普通高中学业水平选择性考试试卷结构（2024）", "url": "https://www.sneac.com/info/1363/17914.htm"},
                {"name": "教育部：2020年起取消高考考试大纲，依据课程标准命题", "url": "http://www.moe.gov.cn/jyb_xxgk/xxgk_jyta/jyta_zgs/202209/t20220923_664071.html"},
                {"name": "普通高中语文课程标准2025年修订文件检索页（岭南大学图书馆）", "url": "https://lib.lingnan.edu.cn/html/identify/zxxkcbzdzb.html"},
                {"name": "陕西省教育科学研究院·新版课程标准解读", "url": "http://jky.sneducloud.com/webArticleAction/toNewsListPage.jhtml?page=1&webArticle.type=lm0404"},
                {"name": "2026年高考语文全国卷创新试题及解析（教育部教育考试院）", "url": "https://www.eol.cn/news/yaowen/202606/t20260607_2742022_9.shtml"}
            ]
        },
        "focus": focus_data,
        "sources": all_sources,
        "subjects": subjects,
    }

    OUT.write_text("window.GKBS_BANK = " + json.dumps(bank, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    (ROOT / "data" / "content").mkdir(parents=True, exist_ok=True)
    (ROOT / "data" / "content" / "bank.json").write_text(
        json.dumps(bank, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    print("Chinese official/extra/total:", chinese_meta["officialCount"], chinese_meta["extraCount"], len(chinese_units))
    print("Chinese translation pairs:", chinese_meta["autoTranslationPairs"], chinese_meta["manualTranslationPairs"], "extra cloze:", chinese_meta.get("extraClozeCount", 0))
    print("English unique words:", word_count, "units:", len(english_units), "frequency units:", len(english_frequency_units), "frequency counts:", english_frequency_counts, "extra units:", len(extra_en_units), "extra items:", extra_en_items)
    print("Chemistry units/items/short/equations/total:", len(chem_units), chem_meta["items"], chem_meta.get("shortBlanks", 0), chem_meta.get("equations", 0), chem_meta["questions"])
    print("Biology units/items/short/total:", len(bio_units), bio_meta["items"], bio_meta.get("shortBlanks", 0), bio_meta["questions"])
    print("Warnings:", len(warnings))
    for w in warnings[:50]:
        print("  WARN", w)
    print("Wrote:", OUT, OUT.stat().st_size)


if __name__ == "__main__":
    main()
