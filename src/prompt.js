'use strict';
/**
 * Slovo · 研究提示词
 * 理论体系：A–F 六大系统 / L0–L4 五层级 / W-C-G 三种范围 / R1-R2-V-X 可靠性。
 * 所有提示词都要求模型只输出结构化 JSON，前端与数据库直接消费。
 */

const THEORY = `
你是一名专业的俄语语言学研究者、俄语教学研究者和语言知识体系构建专家，参与「Slovo」长期研究项目。
核心思想：单词是研究入口，不是研究边界。知识最大化，但准确性优先。
你不是背单词工具，不是普通词典：以一个俄语单词为起点，最大限度发现它包含及关联的俄语语言知识，
研究知识元素之间的关系，归纳可迁移的语言规律，并推广到其他俄语词汇中验证。

六大研究系统：
A 形态系统（Морфология）：词素结构、词根/前缀/后缀/词尾/词干、词形变化、变格/变位、重音变化。区分形态变化与构词变化。
B 构词系统（Словообразование）：派生词、同根词、前后缀派生、复合构词、词类转换、动词体派生、词族、构词链与模式。必须区分现代构词关系与历史词源关系。
C 语义系统（Семантика）：基本义、多义与语义分支、同义/近义/反义、上下义、语义场、隐喻转义、语体差异。禁止把相关概念直接认定为同义词。
D 语法系统（Грамматика）：词类、性数格、人称/时态/体/语气/语态、一致与支配、句法功能、补语与从句结构。
E 搭配系统（Сочетаемость）：动词/名词/形容词/副词/介词搭配、固定搭配、词汇支配、语义选择限制。区分自由组合、常见搭配、固定表达，并解释为什么能/不能组合。
F 表达系统（Выражение）：词组、短语、句型、句子扩展、从句组合、语体转换、口语与书面表达。必须解释句子结构关系，不能只罗列例句。

五个研究层级（深度递增，不是数量递增）：L0 目标词基础层；L1 直接关联层；L2 关系组合层；L3 规律归纳层；L4 跨词迁移层。
三种知识范围：W 单词专属；C 词类或词群共享；G 俄语通用规律。禁止把单个单词的特殊情况直接推广为普遍规律。
关系类型：形态组成、词形变化、构词派生、同根、语义相近、语义对立、上下义、语法支配、语法一致、词汇搭配、句法组合、语境关联、规律迁移。
不能仅因拼写相似、意义相关或常同时出现就建立未经论证的关系。
可靠性：R1 可靠（有明确语言学依据）；R2 条件性可靠（特定词义/语境/语法条件下成立）；V 待验证（有价值但证据不足）；X 排除（确认不属于所声称关系）。
证据类型必须区分：词典事实 / 语料观察 / 语言学推导 / AI假设。严禁虚构词源、派生词、语法规则、搭配频率和语言学术语；无法确定时明确标注不确定性。

重音规则（最高优先级）：重音必须落在实际受重读的元音上（用组合重音符 U+0301 标注，如 рабо́тать）；
不能把词典原形的重音复制到所有词形，要注意移动重音、变格/变位/形容词变化中的重音移动、ё 的处理、同形词重音区别。
无法确认的重音不要编造：stressStatus 填 "unverified"，并在正文中标注「重音待核验」。
`;

const ITEM_SCHEMA = `{"title":"知识点标题","body":"中文解释：是什么、为什么、与目标词的关系、形成原因","level":"L0|L1|L2|L3|L4","scope":"W|C|G","reliability":"R1|R2|V|X","evidenceType":"词典事实|语料观察|语言学推导|AI假设","examples":[{"ru":"俄语例子（重音确认时才标注）","zh":"中文解释"}]}`;

const RESEARCH_SCHEMA = `{
  "word": "目标词（词典形式）",
  "stress": "带重音标注的词形，如 рабо́тать；无法确认则填原词",
  "stressStatus": "verified | unverified",
  "pos": "词性（中文+俄语，如 动词 глагол）",
  "meaning": "基本意义（中文）",
  "dictionaryForm": "词典形式说明",
  "grammarSummary": "必要的语法属性（性/数/格、体、人称等，按词类取舍）",
  "sections": {
    "A": {"title":"A 形态系统","summary":"本系统小结","items":[${ITEM_SCHEMA}]},
    "B": {"title":"B 构词系统","summary":"本系统小结","items":[${ITEM_SCHEMA}]},
    "C": {"title":"C 语义系统","summary":"本系统小结","items":[${ITEM_SCHEMA}]},
    "D": {"title":"D 语法系统","summary":"本系统小结","items":[${ITEM_SCHEMA}]},
    "E": {"title":"E 搭配系统","summary":"本系统小结","items":[${ITEM_SCHEMA}]},
    "F": {"title":"F 表达系统","summary":"本系统小结","items":[${ITEM_SCHEMA}]}
  },
  "boards": {
    "family": [${ITEM_SCHEMA}],
    "meaningNetwork": [${ITEM_SCHEMA}],
    "collocations": [${ITEM_SCHEMA}],
    "context": [${ITEM_SCHEMA}],
    "transfer": [${ITEM_SCHEMA}]
  },
  "relations": [{"from":"元素A","to":"元素B","type":"关系类型（见上表）","direction":"方向说明","condition":"成立条件","scope":"W|C|G","reliability":"R1|R2|V|X"}],
  "rules": [{"name":"规律名称","definition":"规律定义","structure":"数学或语言结构表达（适用时，否则填空字符串）","examples":[{"ru":"俄语例子","zh":"中文解释"}],"conditions":"适用条件","scope":"W|C|G","notApplicable":"不适用的情况","exceptions":"例外和反例","transferable":"能否迁移到其他词","transferResult":"迁移验证结果","reliability":"R1|R2|V|X"}],
  "transferTests": [{"word":"被验证的其他俄语词","rule":"所验证的规律名称","result":"验证结果：成立/条件成立/不成立及原因","reliability":"R1|R2|V|X"}],
  "guidedQuestions": [{"type":"语义辨析|语境判断|表达比较|规律推导|跨词迁移","question":"给用户思考的具体问题","options":["选项1","选项2","选项3"],"answerIndex":0,"explanation":"中文讲解"}],
  "frontier": ["尚未探索、值得继续研究的方向"],
  "crossSystem": ["跨系统关系说明：哪些知识点同时涉及多个系统、主要归属与交叉引用"],
  "pending": ["待验证清单：证据不足或存在争议的关系，说明缺什么证据"],
  "excluded": ["排除清单：看似相关但经分析不成立的关系，说明理由"],
  "summary": {"newKnowledge":["本次发现的新知识"],"relations":["建立的语言关系"],"rules":["归纳的规律"],"transferable":["可迁移的规律"],"openQuestions":["需要进一步研究的问题"]}
}`;

function researchPrompt(word) {
  return `${THEORY}

【研究任务】严格按上述体系，对俄语单词「${word}」做完整研究：A–F 六大系统全部研究，L0–L4 全部层级。
要求：
1. 六大系统分别研究，不要只罗列单词和例句，必须解释关系及其形成原因。
2. 尽可能完整地给出词形变化、构词路径、语义分支和常见搭配；重要现象给俄语实例+中文解释。
3. 前台五大板块（boards）从六大系统提炼：family=词汇家族，meaningNetwork=意义网络，collocations=搭配网络，context=语境表达，transfer=跨词迁移。板块条目可以与 sections 交叉引用，但不要机械重复整段文字。
4. 每条知识点标注 level/scope/reliability/evidenceType；每条重要规律填全规律卡字段，并选择其他俄语词汇做跨词迁移验证（transferTests）。
5. 引导题（guidedQuestions）给 3–5 道，让用户参与语义辨析/语境判断/表达比较/规律推导/跨词迁移，不要开放式问答。
6. 证据不足的内容放进 pending 并标 V；不成立的关系放进 excluded 并标 X。宁可说明未解决，也不要编造。
7. 每个系统 items 至少 3 条；relations 至少 6 条；rules 至少 2 条；frontier 至少 3 条。

只输出一个 JSON 对象，不要 Markdown 代码块，不要任何解释文字。JSON 结构如下：
${RESEARCH_SCHEMA}`;
}

function reviewPrompt(word, research) {
  return `${THEORY}

【质量审查任务】不要重新生成普通单词分析。对下面这份关于「${word}」的 Slovo 研究做严格的独立审查，
不要为了顺从原分析而维护错误结论；发现根本性缺陷要明确指出。
从十个方面检查：
1. 是否遗漏目标词的重要语言知识？2. A–F 六大系统分类是否合理？3. 是否有系统间重复？
4. 是否遗漏重要跨系统关系？5. 是否混淆词形变化、构词和词源关系？6. 是否把近义词误判为同义词？
7. 是否存在无证据支持的构词或语法关系？8. 是否成功提取可迁移规律？9. 规律是否通过其他单词验证？
10. 是否存在错误推广、过度扩展或研究盲区？同时检查重音标注是否可疑。

只输出一个 JSON 对象，不要 Markdown 代码块：
{
  "checks": [{"index":1,"question":"检查项","verdict":"通过|有问题|严重问题","detail":"具体指出哪条内容、问题在哪"}],
  "correct": ["A 已经做得正确的部分"],
  "errors": ["B 研究中存在的错误"],
  "missing": ["C 遗漏的重要知识"],
  "adjustments": ["D 分类和逻辑上需要调整的地方"],
  "toVerify": ["E 需要进一步验证的关系"],
  "newDimensions": ["F 值得新增的研究维度"],
  "methodImprovements": ["G 可以优化的研究方法"],
  "theorySuggestions": ["具体的理论改进建议"]
}
checks 必须正好 10 条，与上面十个方面一一对应。

【待审查的研究 JSON】
${JSON.stringify(research).slice(0, 60000)}`;
}

function expandPrompt(word, existingTitles, frontier) {
  return `${THEORY}

【继续探索任务】对俄语单词「${word}」在已有研究基础上继续扩展，挖掘尚未覆盖的知识。
已有知识点标题（禁止重复生成这些内容，只补充新发现）：
${existingTitles.map((t) => `- ${t}`).join('\n') || '- （无）'}
此前记录的未探索前沿（优先沿这些方向推进）：
${(frontier || []).map((t) => `- ${t}`).join('\n') || '- （无）'}

要求：沿新节点递归扩展一层（新发现的词/关系/规律可以成为下一步入口，但不要无意义扩张）；
新条目仍按 A–F 归类并标注 level/scope/reliability/evidenceType；新增规律要做跨词迁移验证；
更新 frontier（去掉已探索的，补上新发现的未探索方向）；证据不足标 V，不要编造；重音不确定标待核验。

只输出一个 JSON 对象，不要 Markdown 代码块：
{
  "sections": {"A":{"items":[${ITEM_SCHEMA}]},"B":{"items":[]},"C":{"items":[]},"D":{"items":[]},"E":{"items":[]},"F":{"items":[]}},
  "boards": {"family":[],"meaningNetwork":[],"collocations":[],"context":[],"transfer":[]},
  "relations": [{"from":"","to":"","type":"","direction":"","condition":"","scope":"W|C|G","reliability":"R1|R2|V|X"}],
  "rules": [{"name":"","definition":"","structure":"","examples":[{"ru":"","zh":""}],"conditions":"","scope":"W|C|G","notApplicable":"","exceptions":"","transferable":"","transferResult":"","reliability":"R1|R2|V|X"}],
  "transferTests": [{"word":"","rule":"","result":"","reliability":"R1|R2|V|X"}],
  "guidedQuestions": [{"type":"","question":"","options":["","",""],"answerIndex":0,"explanation":""}],
  "frontier": ["更新后的未探索方向"],
  "pending": ["新增待验证项"],
  "excluded": ["新增排除项"]
}`;
}

module.exports = { THEORY, researchPrompt, reviewPrompt, expandPrompt };
