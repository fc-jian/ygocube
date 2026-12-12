# 07 - 接口与协议契约（当前版本）

> 本文、`cube/packages/shared/src/index.ts`、cube API controller 和 srvpro
> `cube.coffee` 共同组成契约。修改任一侧时先更新字段/错误码，再更新实现。

## 1. 三侧连接

```text
浏览器 ── REST/SSE ──▶ cube API ── HTTP + X-Cube-Api-Key ──▶ srvpro
                                                                  │
                                                                  └─ spawn 参数
                                                                     ▼
                                                               ygopro 宿主/客户端
```

根 API 前缀由 Web 的 `/api` 代理提供；文档中的路径均为去掉该代理前缀后的路径。

## 2. 浏览器 ↔ cube API

### 2.1 鉴权

- 权限类型绑定控制器／方法元数据（玩家、管理员、创建者列表、创建比赛、候选追加），
  不根据请求 URL 字符串分流。路由接受的大小写及尾斜杠变体必须执行相同鉴权。
  已匹配路由的 `:tid` 参数优先于 header/query；不能借另一比赛身份访问目标比赛。

- 玩家默认需要 `tid + pid + token`。比赛路由以 path 中的 `tid` 为准；浏览器 REST 与
  SSE fetch 流显式携带当前页面的 `X-Tournament-Id/X-Player-Id/X-Token`，避免同一比赛
  多玩家标签页互相覆盖身份；兼容按比赛隔离的 `yc_pid_<tid>/yc_token_<tid>` cookie。
  从持久化身份恢复时同步 cookie；免 token 模式仍携带当前玩家 ID。
  退出登录清除该玩家的持久化凭证和页面身份、终止流连接；同浏览器同身份页面同步退出，
  不注销其他玩家。旧全局 cookie/query 仅作非敏感 ID 兼容入口；
  token 只接受比赛隔离 cookie 或 header。显式玩家 header 身份优先于 cookie；一旦提供
  `X-Player-Id` 或 `X-Token`，两者必须完整且配对，不从其他标签页的 cookie 补齐。
- `/admin/*` 使用两种身份：超级管理员使用 `X-Admin-Token`；比赛创建者使用
  `X-Create-User` + `X-Create-Token`，且只能访问 `created_by` 与该用户名一致的
  `/admin/t/:tid/*` 路由。比赛专有 admin token 已取消，旧 token 立即失效。
- `POST /tournaments` 普通创建者必须同时使用 `X-Create-User` 与 `X-Create-Token`；
  super token 仍可直接创建。响应只返回 `tid/url/created_by`，不再生成比赛管理 token。
- 比赛关闭 token 鉴权后仍要求 pid 对应一名已报名且 active 的玩家；super token
  仍可作万能玩家 token。
- 失败统一为 `401 {ok:false, code:"AUTH_REQUIRED", fields:[...]}`；跨比赛创建者访问返回
  `403 FORBIDDEN`。创建用户 token 只存 SHA-256 哈希，无法读取旧值；删除用户或重新生成
  token 会立即撤销其全部比赛管理权限。旧比赛 `admin_token_hash` 迁移为 null，代码不再验证。

`create_users` 由 super admin 管理：`GET/POST /admin/create-users` 列表/创建，
`DELETE /admin/create-users/:username` 撤销。用户名规范化为小写，允许 1--32 位
ASCII 字母、数字、`.`、`_`、`-`；数据库只保存 token 哈希。比赛记录 `created_by`
（权限用户名或 `super-admin`）和不可变 `card_pool_id`。

### 2.2 创建参数

`POST /tournaments` 和管理员 `PUT /admin/t/:tid/config` 的业务字段包括：

```text
name, maxPlayers, mode(single|match), cardPool
packSize, packSizeMultiple(legacy), packCount, packStrategy, extraRatioPercent
dropMode(legacy), dropPublic, draftMode, evenPackCount
pickSeconds, reserveSeconds, reseatEachRound
deckbuildingSeconds(null=无限), mainMin, mainMax, extraMax, sideMax, maxCopies
timeLimit
matchFormat(round_robin|swiss|double_elimination)
swissRoundCount, playoffSize
```

默认 `packSize=24`、`pickSeconds=40`、`reserveSeconds=400`、`deckbuildingSeconds=null`、`extraRatioPercent=null`、`extraMax=30`、`sideMax=30`、
`maxCopies=1`。`cardPool` 必须是已存在的卡池名；新写入接口拒绝缺省或 `full`。
普通 Cube 按本人抓到的精确编号解锁构筑。主卡、额外、副卡合计，每种卡可投入
`maxCopies` 张，同一卡的异画共用此额度。规则上同名的不同卡各自享有额度，同一
规则卡名通常合计最多 3 张；自定义 `maxCopies` 大于 3 时沿用该值作为合计上限。
未使用区逐个精确编号显示当前还能加入的份数。多个编号可竞争同一剩余名额，
玩家实际加入一张后才消耗名额。
历史配置仅指定 `packSizeMultiple` 时，报名页和管理台按在赛人数乘以该倍数返回有效的 `config.packSize`，未报名时按人数上限预估。该值不写回原始配置，发牌时按实际人数重新计算。

创建时默认生成 `4×玩家数` 个牌堆（卡池不足时按完整堆数减少轮数），并按人数写入推荐赛制：
3--8 人为瑞士 3 轮无淘汰（2 人因无法安排三轮不重复对手而推荐单循环），9--16 瑞士 4 轮 Top 4，17+ 瑞士
`ceil(log2(n))+1` 轮 Top 8。首场对局生成后赛制锁定。

所有写入字段都做运行时白名单、整数/布尔/枚举与交叉约束校验；当前硬上限为
32 名玩家、1000 张/堆、10000 堆、单区 250 张和 7 天计时。未知字段与 NaN/小数
等非预期数值返回 `BAD_PAYLOAD`，不会直接写入事件日志。

`extraRatioPercent` 为可选整数 `0--100`。非空时每堆额外卡数按实际堆大小四舍五入，
主卡/额外卡分别随机取出后合并混洗，并覆盖 `packStrategy`；最后短堆按实际大小计算。
资源不足时 `start_draft` 返回 HTTP 400 的 `INSUFFICIENT_PACK_RATIO`，详情包含
`requiredMain/availableMain/requiredExtra/availableExtra`，不会产生牌堆或阶段事件。
传入 `null`（或旧比赛缺少字段）表示沿用 `packStrategy`。

卡池成员、名称与角色由各实例独立提供。`server.pool_data_file` 指定私有 JSON 文件，相对路径以配置文件目录为基准。未指定时使用数据库目录下可选的 `private/pools.json`。显式设置的文件必须可读且有效。新实例可从空库启动；已有实例继续使用其 SQLite 数据。文件格式与部署步骤见[项目维护](11-branch-release-plan.md)。

采用 Edison 规则的卡池按每个精确编号的实际份数保存。
卡池列表、详情和管理接口以 `draftFormat: "edison_e3"` 标识该池。`count` 为总张数，
`codes` 中同一编号每出现一次代表一张，管理端保存时也按此计数。候选池仍按精确编号去重。
选择该池时服务端将 `draftFormat` 写入比赛配置。开局随机分配一次座位，此后座位固定。
按实际参赛人数每人每轮发一包，前一轮全桌选完才发下一轮。
参赛人数为 2 至 9 人。首轮和末轮均顺时针传递，每包 20 张主卡，每手选 1 张。
第二轮逆时针传递，每包 20 张主卡，另加最多 15 张额外卡。6 至 9 人时每包额外张数取
`min(15, floor(额外卡总张数 / 实际人数))`。
所有包按实际份数不放回抽取，同包可重复。剩余卡沿用 `dropPublic` 控制公开性。
第二轮每手同时从本包各选一张主卡、一张额外卡，额外卡耗尽后继续单抓主卡至空包。
固定规则优先于通用组包、换座和复制设置。构筑按本人精确卡号实际抓取数量计数，
主卡、额外、副卡合计每种规则同名卡最多 3 张。

本人队首的 `pack` 在此模式返回 `draftRound`（1 至 3）和 `requiresPair`。
双选时 `POST /t/:tid/pick` 同时传主卡 `card_code` 和额外卡 `extra_card_code`。
服务器原子记录两张抓牌、结算一次计时并传包一次。单抓沿用 `card_code`。
选牌和预选可附 `pack_index` 与 `cards_left`，只对该包的当前手生效。Web 端对所有轮抽形式都带上这两个值，写入结果不明时重新读取本人状态，不自动重发。
双选时预选按主卡、额外卡分别保留最新选择，本人状态返回 `pickAlternative` 和
`pickAlternativePartner`；超时按类别分别采用预选或现有抓位规则补齐。
双选的两张卡共享同一手的抓位，统计时都使用这手开始时的张序。回溯至该次
`pick` 事件同时恢复两张抓牌、卡组和传包结果。

### 2.3 玩家端点

| 方法/路径 | 说明 |
| --- | --- |
| `GET /health` | 公共健康检查 |
| `GET /tournaments` | 公共比赛简表 |
| `GET /pools` | 公共卡池名称/数量/`isDefault` 和合法池的 `url`，另有 `composition: { main, extra, unavailable }`。按入池份数统计可用主卡、额外卡与失效卡，Edison 保留副本，候选池排除在外。旧服务可省略。前端用共享组包逻辑预检，响应不含卡号或牌序 |
| `GET /pools/:name` | 公共卡池元数据与有序 exact code 列表，保留实体副本，包含 `candidateCount/candidateUrl`。`cardRevision` 是卡牌资料及该池抓位统计的不透明版本。版本相同时只需补取新出现的编号，版本变化时重新取卡牌详情。旧服务未返回版本时仍可完整刷新。name 必须匹配 `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` |
| `GET /pools/:name/cards?q=&codes=` | 公共卡牌元数据、卡池内状态和该池 exact-code 抓位统计 |
| `GET /pools/:name/candidate` | 公开读取绑定候选池的 exact code 列表与数量 |
| `GET /pools/:name/candidate/cards?q=&codes=` | 候选池卡牌元数据；`poolStatus` 为 `not_in_pool/in_pool/in_candidate` |
| `POST /pools/:name/candidate/cards` | 需要任意有效玩家三要素；`{codes:number[]}` 只追加候选卡，不提供删除/替换 |
| `GET /meta` | 公开返回 `srvpro.host/gamePort`、`webDuel.enabled`、`cardPoolUpdatedAt` 和 `cardPoolVersion`。版本为按读取顺序连接各 CDB 的 SHA-256 十六进制摘要，再取 SHA-256 的前 12 位十六进制。每个版本首次成功载入时记录主卡库和扩展卡库（顶层 `expansions/*.cdb`）中最新的文件修改时间，使用 ISO 8601 UTC 字符串。同一实例重复部署相同内容、恢复旧版本时沿用该版本的时间。完整摘要和首次导入时间仅保存在本机数据库。仅有缓存、合成卡库或时间不可用时为 `null`。旧服务可能省略此字段。前端按北京时间展示，不使用进程启动、网页构建、卡名映射或自定义卡池编辑时间代替。 |
| `GET /t/:tid` | 阶段、配置摘要、玩家、`authRequired` |
| `POST /t/:tid/join` | 报名 `{player_id,display_name}`，返回一次性 token |
| `POST /t/:tid/player/name` | 报名阶段由本人修改 `{display_name}`；需要玩家身份，记录 `player_rename` 事件 |
| `POST /t/:tid/player/ready` | 报名阶段由本人设置 `{ready:true|false}`；记录 `player_ready` 事件，准备状态对所有报名玩家公开 |
| `POST /t/:tid/player/draft-confirm`（`/confirm-draft`、`/start-draft-confirm` 兼容别名） | 管理员发起开始选牌后，由本人在 60 秒内确认；最后一名玩家确认时原子生成牌堆并进入 drafting，超时则取消且不产生牌堆 |
| `POST /t/:tid/player/withdraw`（`/player/leave` 兼容别名） | 仅报名阶段由本人退出；记录 `player_remove` 事件、释放名额并清除本人报名投影；选牌开始后返回 `WRONG_PHASE` |
| `GET /t/:tid/state` | 当前玩家视角完整状态（牌堆、队列、reserve、构筑、当前对局）。`serverNow` 为本次状态响应的服务端 Unix 毫秒，供选牌、保留时间和构筑倒计时校准，旧服务可省略。构筑阶段的 `deckIssues` 按锁定规则返回本人的区域张数缺口、放错区域的卡及副本违规卡号。开始选牌确认窗口的 `draftStartConfirmation.serverNow` 为响应时的服务端 Unix 毫秒，供玩家页和管理台按单调时钟显示倒计时，由服务器判定确认是否逾期 |
| `GET /t/:tid/draft-review` | 仅完赛后向经鉴权的参赛本人返回 `{hands,names}`。每手提供原牌堆编号、当时剩余卡号（保留重复）、本人选择及是否超时自动选。Edison 同手双选合并。按事件顺序还原，管理员后续移除玩家不会改变先前的可选牌。未完赛返回 409。复盘按需读取，不通过 SSE 广播 |
| `GET /t/:tid/pool` | 当前比赛 drop 前卡池（需玩家鉴权） |
| `GET /t/:tid/cards?q=` / `?codes=` | 卡牌元数据/效果文本搜索或批量读取；`q` 按空白拆分为 AND 关键字，无隐含 30/50 条上限，结果按卡名命中数量及关键字顺序优先 |
| `GET /t/:tid/cards/status?codes=` | drafting 按玩家视角返回 `not_in_pool/dropped/picked/seen/unknown`；deckbuilding 及之后返回全局 `not_in_pool/dropped/picked/other_picked`；返回 exact 请求 code |
| `POST /t/:tid/pick` | `{card_code,target_zone?,extra_card_code?,pack_index?,cards_left?}`，passing 队首选牌。牌堆编号和剩余张数需成对提供 |
| `POST /t/:tid/pick/alternative` | `{card_code,pack_index?,cards_left?}`，记录本人最后点击的候选牌，超时自动选择优先使用 |
| `POST /t/:tid/pause` | 已废弃，返回 `410 PAUSE_VOTING_REMOVED`；玩家不能暂停/投票/恢复 |
| `POST /t/:tid/deck/move` | `{card_code,from,to,index?,from_index?}`，`to=pool` 可移出构筑 |
| `POST /t/:tid/deck/sort` | YGOPro `deck_sort_lv` 逻辑，显式整理 main/extra/side |
| `POST /t/:tid/deck/shuffle` | 只随机 main 顺序，模拟洗牌 |
| `POST /t/:tid/deck/lock` / `unlock` | 校验并锁定/解锁构筑 |
| `GET /t/:tid/deck.ydk` | 下载 `cube-deck-<tid>-<pid>-<timestamp>.ydk` |
| `GET /t/:tid/matches` | 当前玩家全部对局和本桌 room info |
| `GET /t/:tid/ranking` | 公开积分/净胜局/OMW 排名 |
| `GET /t/:tid/stream` | SSE，浏览器 fetch 流使用当前页面身份 header，兼容比赛隔离 cookie；token 不写入 URL |
| `POST /cube/result` | srvpro webhook；需 `X-Cube-Api-Key`，幂等处理 |

小世界独立工具不属于比赛玩家接口，不需要 tournament/player/token 鉴权：

| 方法/路径 | 说明 |
| --- | --- |
| `POST /tools/small-world/calculate` | body `{deckCodes:number[],handCodes?:number[],allowSameHandTarget?:boolean}`；省略或传空手牌时扫描主卡组全部 unique 怪兽，从 `cards.cdb` 元数据计算所有合法路径 |

响应结构：

```text
{
  cards: CardInfo[],
  paths: [{handCode, bridgeCode, targetCode, handBridgeShared, bridgeTargetShared}],
  unknownCodes: number[],
  summary: {deckCount, handCount, eligibleDeckCount, eligibleHandCount, pathCount, handMode}
}
```

`handBridgeShared` 与 `bridgeTargetShared` 取 `race|attribute|level|atk|def`。
`deckCodes` 按主卡组处理；非怪兽卡和额外卡静默跳过，未知 code 返回在
`unknownCodes`。`handCodes` 省略或为空时，`handMode=deck_unique`，每个 unique 主卡组
怪兽分别扣除一张实体副本后作为候选手牌；中间卡与目标卡相同 code 时必须有至少两张
剩余实体副本。默认情况下，手牌与检索目标不能是同一个精确编号；请求
`allowSameHandTarget=true` 可显式放开这一限制，但仍遵守实体副本数量规则。提供手牌时
`handMode=provided` 并保持显式手牌语义。请求数组只接受正整数 code，选项只接受布尔值；
格式错误返回 `BAD_SMALL_WORLD_INPUT`。

`state` 的 passing 视角按当前 seat 从左到右返回 players/queueLengths；本人队首
牌面才会出现在 `pack.cards`。`cardsRemainingToDraft` 在整轮公平时是精确值，
否则标记 `cardsRemainingExact=false`。`pickAlternative` 只返回当前玩家最后点击
的候选牌编号；它不会改变牌堆，超时自动选择时若仍可用则优先选中。
无当前牌堆的有效预选时，使用比赛绑定 `cardPoolId` 的 exact code 历史统计，选择未舍入的 `averagePickPercentage` 最低者；最低值并列时均匀随机。无统计的卡不优先于有统计的卡；全部无统计或未绑定有效卡池时，在剩余卡中均匀随机。串行和传堆模式一致；最终选择仍写入既有选牌事件，回放不重新抽签。

### 2.4 管理端点

| 方法/路径 | 说明 |
| --- | --- |
| `POST /admin/t/:tid/state` | 空请求体沿用完整比赛管理视图。控制台轮询发送 `{view:"summary"}`，返回比赛设置、玩家、计时、对阵及冲突、`pickSummary`（各座位选牌数和 `lockedAt`）、`packSummary`（各堆编号、张数）、`lastEventSeq` 及 `canResumeDraft`（构筑期尚有可继续的选牌进度）。摘要省略牌堆顺序、弃牌、选牌记录、完整卡组和房间密码。事件列表在展开时间线时读取。`matchTableConflicts` 仅含当前比赛在对局表中桌号重复的记录，每条含 `id, round, tableNo, playerA, playerB, resultA, resultB`。管理台按轮次和桌号分组。重复桌号只能通过已有离线流程修正 |
| `GET /admin/t/:tid/draft-history?pack=0` 或 `?player=<id>` | 仅本场管理员可读。必须二选一：按零基牌堆编号返回该堆的原始顺序和选择记录；按精确玩家 ID 仅返回该玩家的选择记录。键为 `{pack?,picks}`。非法筛选返回 400，目标不存在返回 404 |
| `POST /admin/t/:tid/start_draft` | 发起 60 秒全员确认窗口前，按实际在赛人数与卡池预检，失败不写确认事件。`INSUFFICIENT_PACK_RATIO` 的 `details` 另含 `missingMain` 与 `missingExtra`，`BAD_POOL_IMPORT` 表示存在失效卡。最后一人确认时在发牌事务内按最新卡池再次校验。按发起时仍在赛的报名玩家固定确认名单，仅全员确认后才发牌。开赛前退赛者保留记录，不占轮抽座位；开赛后退赛沿用既有轮抽顺序。恢复报名限开赛之前或已占轮抽座位且未编排对局的玩家。窗口内重复请求幂等 |
| `POST /admin/t/:tid/phase` | 从构筑返回选牌时，传堆模式恢复队首或发出尚未分发的下一轮，串行模式恢复未选完的光标和截止时间；已选完返回 409 `DRAFT_COMPLETE`。进入 matches 时按实际整理规则预检在赛玩家。需确认时返回 `requires_confirmation, invalid_decks, preview_key`。每行含原有 `errors`、结构化 `issues`、整理后主卡缺口 `mainShortfall`、移入副卡和退回池的张数。缺口大于零将取消资格，其余自动整理。网页确认同时提交 `confirm_invalid_decks:true, preview_key`。若仍有异常且名单或处理结果变化，重新返回预览。全部恢复合规时直接进入对战。兼容仅传布尔值的旧调用 |
| `PUT /admin/t/:tid/config` | 报名阶段修改配置 |
| `PUT /admin/t/:tid/match-format` | 首场前设置/修改明确赛制 |
| `POST /admin/t/:tid/matches/start` | 建立指定轮次排表并异步建 srvpro 房间 |
| `POST /admin/t/:tid/matches/advance` | 当前轮结果齐全后管理员确认下一轮 |
| `POST /admin/t/:tid/match/result` | 管理员录入/修正 0--2 局比分。当前轮同一桌号对应多场时返回 409 `MATCH_TABLE_CONFLICT`，避免将比分记到另一场 |
| `GET /admin/t/:tid/events?limit=&before=` | 事件时间线分页，默认最近 1000 条；`before` 为 seq 游标 |
| `POST /admin/t/:tid/pause` / `pause/resume` | 冻结计时或结束暂停 |
| `POST /admin/t/:tid/resume` | 恢复管理员暂停；`pause/resume` 为兼容别名 |
| `POST /admin/t/:tid/security` | `{require_token:false}` 关闭该比赛 token 鉴权 |
| `GET /admin/mine/tournaments` | 创建者列出自己创建的比赛；super 可复用全局列表 |
| `GET /admin/t/:tid/pools` | 比赛创建者或 super 读取全部卡池；返回 `{pools,canEdit}`，非 super 只读 |
| `POST /admin/t/:tid/players/:pid/token` | 重设玩家 token |
| `POST /admin/t/:tid/players/:pid/reserve` | `{seconds}`：选牌阶段给指定玩家增加 reserve；事件保存余额/deadline 快照 |
| `PUT /admin/settings/default-pool` | super 设置全局默认卡池 |
| `GET/POST/PUT/DELETE /admin/pools...` | 卡池建立、编辑、随机采样、删除；删除在进行中的比赛仍引用该池时返回 `POOL_IN_USE` 及占用比赛摘要，避免后续选牌失效 |
| `GET /admin/t/:tid/events` | 事件时间线 |
| `GET /admin/t/:tid/revert/preview?seq=` | 回溯影响预览 |
| `POST /admin/t/:tid/revert` | `{seq,confirm_name}` 硬回溯并保持冻结 |
| `POST /admin/t/:tid/unfreeze` | 回溯后恢复计时/房间编排 |
| `GET /admin/create-users` | super admin 列出创建权限用户（不返回 token） |
| `POST /admin/create-users` | super admin 创建用户名并生成一次性随机 create token |
| `POST /admin/create-users/:username/token` | super admin 轮换 token；旧 token 立即失效，新明文只返回一次 |
| `DELETE /admin/create-users/:username` | super admin 立即撤销创建权限 |

硬回溯同时恢复目标事件的名称、配置、卡池身份与 token 鉴权设置，比赛列表与详情使用一致的恢复结果。新比赛在创建事务内保存初始快照；回溯保留目标之前的历史快照，仅删除目标及未来快照后写入冻结状态，避免连续回溯继承较晚分支的配置。尚未硬回溯的旧比赛可在首次回溯时保存原始配置基线。旧比赛若目标前没有名称快照或命名事件，已丢失的原名不能推断，仍保留当前持久化名称。已被旧版本硬回溯、且目标前没有可信快照或完整 `config` 事件的历史无法安全重建；预览与执行均返回 HTTP 400 `REVERT_BASELINE_UNAVAILABLE`，不修改比赛或关闭房间。

卡池 `POST` 既接受 `codes:number[]`，也接受 `importText`。文本每行支持
`code` 或 `code<TAB>name`；后端以该 code 的字面原名比较，返回每一行的
`invalid`、`missing_code`、`name_mismatch`，以及 `filtered`/`missingCodes` 汇总。

### 2.5 SSE 脱敏事件

事件名为 `phase`、`pack`、`pick`、`pause`、`deck`、`match`、`notice`：

- `pick` 只含 player/auto，不含 card code；
- `pack` 的 passing 队列只含数量；
- `deck` 只含 player id；
- `match` 不广播其他桌房间名。

客户端收到事件后 refetch `/state`；请求进行中收到的新事件必须在请求结束后补拉，不能丢弃。
重连成功立即同步状态；退出或切换身份取消旧流及旧身份请求的结果。倒计时使用服务器绝对
deadline 和冻结剩余值。

### 2.6 Guess the Card 小游戏

网页入口为 `/games/guess`，房间链接为 `/games/guess/:roomId`。在 `/games/guess/pools`
浏览小游戏卡池，在 `/games/guess/pools/new` 创建卡池。小游戏共用 `CardsService`、名称索引
和卡图接口。房间、事件、卡池和发牌统计分别存入 `guess_rooms`、`guess_room_events`、
`guess_pools` 和 `guess_round_cards`。房间写入在同一事务内记录事件，再保存状态和已完成轮次的统计。

以下路径均位于 API 的 `/games/guess` 下。创建和加入时由服务端签发房间专用 token。
后续房间操作通过 `Authorization: Bearer <token>` 验证玩家，凭据不放入房间链接。

| 方法/路径 | 请求和响应 |
| --- | --- |
| `GET /rooms` | 公开列出最近最多 50 个可加入的等候房间，返回 `roomId/name/playerCount/maxPlayers/poolId/poolName/expertMode/disableOpeningHints` |
| `GET /cards?q=&page=` | 公开搜索共享卡库，用于配置卡池。每页 24 条，`page` 从 0 开始，空查询按编号浏览，返回 `{cards,totalCount,totalPages,hasMore}`。支持下方的结构化筛选 |
| `GET /card-details?codes=` | 公开按逗号分隔的精确编号读取 `CardInfo[]`，供已显示的猜测卡名打开详情。最多 400 个编号，结果只含存在的非衍生物 |
| `GET /pools` / `GET /pools/:poolId` | 公开列出卡池或读取单个卡池的 `{poolId,name,cardCount,isDefault,browseOnly}`。内置完整卡库的 ID 为 0。建房表单按实例配置的优先级预选，回退到完整卡库 |
| `POST /pools` | 仅接受 Cube 超级管理员的 `X-Admin-Token`。请求为 `{name,codes}`，名称唯一，须有 2–20000 个不重复有效编号。返回卡池摘要。卡池创建后固定成员，供多个房间使用 |
| `GET /pools/:poolId/cards?q=&page=` | 公开查看卡池及统计，默认按净反对数降序。每张牌附 `stats: {appearances,averageGuessTurns}` 和 `votes: {likes,dislikes,mine}`，`mine` 为当前 IP 的 `like/dislike/null`。`browseOnly` 卡池允许分页浏览、票数排序和池内卡名搜索，使用与高手模式相同的跨语种、译名及引号匹配。仅在卡名中匹配，编号、效果、数值与字段详情不作为搜索文本。结构化筛选或非 `relevance` 的通用 `sort` 返回 `400 GUESS_POOL_BROWSE_ONLY` |
| `POST /pools/:poolId/cards/:code/vote` | 公开提交 `{vote: "like" 或 "dislike" 或 null}`，返回该卡的 `{likes,dislikes,mine}`。每个 IP 在每个卡池的每张卡最多保留一个当前选择，可以随时切换；null 取消本 IP 当前投票。重复设置或取消均幂等返回 200，不会重复计票。页面再次点击已选按钮即取消 |
| `GET /pools/:poolId/proposals` | 返回 `{top,voteDate,nextVoteAt,votedCode,votedCodes,dailyLimit,remainingVotes,hasCandidates,canVote}`。`top` 为当前池外前五名，每项为 `{card: CardInfo,votes,voted}`，累计票数降序、卡号升序；`voted` 表示本 IP 历史上已支持过该牌，Top 5 可直接加一票，已投过或名额用尽时禁用。`voteDate` 为北京时间日期，`nextVoteAt` 为下一北京时间零点的 ISO 时间，`votedCodes` 为本 IP 今日投过的卡号，`dailyLimit=10`，`remainingVotes` 为剩余名额。`votedCode` 兼容保留今日首张或 null，不代表名额用尽 |
| `GET /pools/:poolId/proposals/ranking?q=&page=` | 返回完整有票榜单 `{proposals,totalCount,totalPages,hasMore}` 及上述每日状态，每页 24 条，每项为 `{card: CardInfo,votes,rank,voted}`，`voted` 表示本 IP 历史上已支持过该牌。票数降序、卡号升序，`rank` 保留搜索前绝对序号。只按榜内多语种卡名、译名和引号词组搜索。已入池、衍生物及失效卡隐藏；筛选和其他排序返回 `400 GUESS_FILTERS_DISABLED` |
| `GET /pools/:poolId/proposals/cards?q=&page=` | 公开按卡名搜索完整卡库中的池外候选，每页 24 条，支持多语种、译名、引号词组。按异画组归并；池内已有任一异画时整组排除，规则同名卡独立。排除衍生物，仅接受卡名搜索和默认排序，结构化筛选返回 `400 GUESS_FILTERS_DISABLED` |
| `POST /pools/:poolId/proposals` | 公开提交单张 `{code}` 或批量 `{codes: number[]}`，二者必须且只能提供一个。批量包含 1–10 个正整数卡号，按异画归并后不许重复；空列表、超长列表、重复卡号（含同组异画）或混用字段返回 `400 BAD_PAYLOAD`。为每张池外候选各加一票并返回更新状态；同一 immediate 事务校验和写入，任一卡无效、已投过、已入池或名额不足则整批失败，不扣名额或部分计票。每 IP、每池、每北京时间自然日最多投 10 张不同的牌，单卡同一 IP 永久一票，跨日不刷新。重复投历史支持卡返回 `409 GUESS_PROPOSAL_ALREADY_VOTED`，当日超额返回 `409 GUESS_PROPOSAL_DAILY_LIMIT`。异画归并最小有效编号，池内已有异画组返回 `409 GUESS_CARD_ALREADY_IN_POOL`，无效或衍生物返回 `400 GUESS_INVALID_PROPOSAL`。新卡搜索结果附 `proposedByViewer` 标记已投过的牌；选择弹窗支持多选、取消选择及跨搜索／翻页保留，最终一次提交 |
| `GET /pools/:poolId/export.csv` | 公开下载当前卡池全部有效非衍生物成员，按精确编号升序，不受页面搜索和分页影响，只按卡名浏览的池同样可用。UTF-8 BOM、CRLF、CSV 引号转义，附件名为 `guess-pool-<id>.csv`。列包括八位卡片编号、显示名及 SC／NWBBS／日文／英文名称、效果文本、字段及字段编号、大类、主卡／额外、全部子类型、种族、属性、统一等级数值及独立等级／阶级／连接值、原始攻守及 `?=0` 的筛选攻守、灵摆刻度、首发年份、连接方向／数目／位值、类型／种族／属性位值及别名信息。非适用值和缺失语言留空；仅异画可继承原版缺失的对应语言名称。以公式符号开头的文本加前导单引号，避免表格软件执行公式 |
| `POST /rooms` | `{name,playerId,poolId,expertMode?,disableOpeningHints?}`。两个可选布尔值默认为 false，各自独立生效。选择已保存的卡池或内置完整卡库。返回 `{token,room}` |
| `POST /rooms/:roomId/join` | `{playerId}`。等候或轮间可从房间链接加入，房间容量 `maxPlayers` 为建房时的可发卡数。房间内 ID 唯一，返回 `{token,room}` |
| `GET /rooms/:roomId` | 本人视角的房间状态，包括公开座次与开局提示、当前轮次和行动、积分、本人的候选数与猜牌记录、当前选牌及系统结算原因 `finishReason` |
| `GET /rooms/:roomId/spectate` | 匿名只读。返回房间阶段、当前行动及选牌、各座位的开局提示、积分排名和本轮已提交的猜测。猜中或投降的座位返回所持卡片 |
| `GET /rooms/:roomId/cards?q=&page=` | 普通模式按请求玩家当轮开局提示搜索与分页，去掉其他座位的已知牌，没有当轮提示时可搜索房间完整卡池。高手模式按名称搜索完整卡库。猜错的牌保留在搜索结果中 |
| `POST /rooms/:roomId/action` | `{action,version,code?,playerId?,locked?}`。操作为 `start/select/guess/skip/host-skip/surrender/next/finish/leave/remove/set-admission/transfer-host`。`select` 和 `guess` 在普通模式需要本人候选内的 `code`，高手模式可使用全卡库有效非衍生物的编号。`remove` 需要被移除玩家的 `playerId`。返回更新后的本人视角，退出返回 200 空响应 |

- 两个小游戏都返回 `admissionLocked`，旧房间默认为开放。房主用 `{action:"set-admission",locked,version}` 切换入座状态。猜卡允许在等候和轮间切换，你画我猜允许在等候时切换。关闭后公共大厅隐藏该房，加入返回 409，原有成员可重连，访客可凭链接观战。重新开放后恢复正常加入规则。
- 房主用 `{action:"transfer-host",playerId,version}` 将管理权移交给另一名在场成员。猜卡允许在等候、轮间移交，你画我猜允许在等候、经典揭晓和接龙揭晓时移交。操作在同一事务内校验身份、阶段和版本，保持座次、分数、当轮状态。房主退出按最早在场成员继任。大厅可从本浏览器保存的最近房间入口返回，链接不包含凭证。

- 卡片评价仍在 `guess_pool_card_votes` 保存可修改或取消的选择。新提议追加至 `guess_pool_proposal_ballots`，唯一键为 `pool_id + voter_hash + code`，每日计数与插入在同一 immediate 事务中校验。旧 `guess_pool_proposal_votes` 原始历史保留，启动时按 IP／卡号取最早记录幂等导入新表，历史重复票按新规则只计一票。重启不重置资格。新增卡仍只供人工审核，不自动入池；入池或离开卡库后在榜中隐藏，历史记录保留。
- 卡池说明不常驻显示，评价、每日新卡额度及 CSV 导出说明放入相应按钮的 hover 提示；错误、票数、选中状态及搜索总数继续直接显示。
- 卡池卡片查询接受 `voteSort=net-dislikes-desc/likes-desc/likes-asc/dislikes-desc/dislikes-asc/relevance`。默认 `net-dislikes-desc` 按反对数减喜欢数从大到小排；另外可按喜欢数或反对数升降序，或通过 `relevance` 使用原检索顺序。显式 `voteSort` 必须与默认 `sort=relevance` 配合，非法值或冲突排序返回 `400 BAD_PAYLOAD`；仅指定其他通用 `sort` 时仍使用原排序。票数仅统计该池，未投票卡按零票参与排序，平票按卡号升序。先应用原查询和筛选，再对全量结果排序、分页。只按卡名浏览的池也支持票数排序，仍只允许卡名查询。该参数不增加其他卡牌检索入口的排序选项。
- 「查看完整榜单」在卡池页的新卡提议区内展开，可原位收起。榜单始终可浏览搜索，与 Top 5 和搜索新增卡共用每日 10 张名额。已支持的牌永久禁用该 IP 的提议按钮，其余牌仅在当日名额用尽时禁用。提交后刷新排名、Top 5 和剩余额度，说明仍放在按钮 hover 内。
- IP 不接受请求正文提供的身份，使用规范化的 TCP 地址；只有回环代理连接可使用被覆盖的 `X-Real-IP`。公开反代必须以连接地址覆盖该头。Next 的卡池 API 代理同样先用连接地址覆盖客户端传入的 IP 头。IPv4 与其 IPv6 mapped 写法归一，数据库只保存使用持久随机盐生成的 HMAC，不返回原始 IP 或哈希。按 IP 返回的卡池响应禁止共享缓存。
- 卡牌搜索入口使用同一分页结构。`totalCount` 为对应卡池与查询筛选后的有效卡牌数，
  `totalPages` 为按每页 24 张计算的页数。零结果返回 0 页，超出末页返回空 `cards` 及实际总数和页数。
  筛选先与入口的卡库、卡池或当轮提示候选取交集，再排序、计数和分页。
  `q` 中用英文双引号包住的词组按连续字串查找，例如 `"等级 5"` 和 `"RANK 4"`，各词组和未加引号的词都须匹配。
  可选参数 `category` 为 1／2／4。`subtype` 可传单个子类型键或由子类型键、`not`、`and`、`or`、括号组成的表达式，
  例如 `(fusion or synchro) and not tuner`。大类键为 `main-deck-monster`（主卡怪兽）、`monster`（怪兽）、
  `extra-deck-monster`（额外怪兽）、`spell`（魔法卡）及 `trap`（陷阱卡），可和其他子类型键组合。
  融合、同调、超量、连接怪兽属于额外怪兽，其余怪兽属于主卡怪兽。
  `not` 在标签或括号组前取反，优先级依次为 `not`、`and`、`or`，
  括号可改变求值顺序。`非`、`与`、`或` 分别等同于这三个运算符。取反在当前入口的卡牌范围内求值，
  仍与大类、其他筛选和候选范围取交集。表达式最多 64 个标签，
  语法不完整或含有未知标签时返回 `400 BAD_PAYLOAD`。
  `attributes` 与 `races` 为位掩码，同一属性或种族栏多选时命中任一即可。`linkMarkers` 为方向位掩码，
  须命中所选的全部箭头。
  数值范围使用 `levelMin/levelMax`、`atkMin/atkMax`、`defMin/defMax`、`yearMin/yearMax`，可单独传任一端点，两端均包含。
  `levelMin/levelMax` 统一筛选怪兽的等级、阶级或连接值。网页用连接值筛选箭头数，并提供方向选择。
  旧接口调用仍可传 `linkCountMin/linkCountMax`，按连接怪兽的箭头位掩码计数。守备筛选限有守备力栏的怪兽。
  攻守按原始数值筛选，攻守为 `?` 时按 0 匹配。
  首发年份取已知 OCG／TCG 最早正式发行年。年份范围只匹配有年份的牌。
- `expertMode` 为高手模式。局内按完整卡库搜索卡名并选牌，跨语种及译名沿用名称索引，使用 NFKC 和大小写归一后的子串匹配。
  同组异画（见 §5 的 `aliasKind`）以全库最小有效非衍生物卡号显示一张，组内异画译名也可匹配。去重后再计数与分页，规则同名卡分别显示。
  搜索、选牌和提交均覆盖全库有效非衍生物，发牌使用所选房间卡池。提交异画组不在本轮答案的牌按猜错处理并消耗行动。
  新建房容量和开轮发牌按池内异画组去重，取池内最小有效编号。已发的牌保留原卡号，同组异画在判定答案和重复猜错时视为同一卡。
  当轮提示及其他座位的牌不会缩小高手模式的检索和选牌范围。
  只用卡名字段匹配，空查询返回空列表，编号、效果、数值及字段详情均不作为检索文本。
  服务端拒绝局内结构化筛选或非相关度排序，返回 `400 GUESS_FILTERS_DISABLED`。
- `disableOpeningHints` 为关闭初始提示。开轮时不生成提示或提示候选集合，玩家与观战者都不返回提示，
  本人 `viewerCardKind` 也为 null。未开启高手模式时仍可搜索整个房间卡池。两个选项随房间保存并向所有视角公开，
  旧房间缺失这两个字段时按 false 读取，沿用原轮次的提示和候选。
- 私有清单可将池标为只按卡名浏览。显式匹配的旧清单可原位升级，进行中的无提示轮次保留原候选。
- 房主可单人或多人开局。每轮独立随机安排座位、首位行动玩家及发牌，同轮卡片编号不重复。
  行动顺序为顺时针，跳过本轮已经猜中的玩家。行动玩家可提交一次猜测或主动跳过，房主也可用
  `host-skip` 结束当前玩家的行动。两种跳过均不计分、不揭晓答案，并按猜错时的顺序轮转。
  只剩一人未猜中时，下次仍由此人行动。
- 普通模式猜中按 exact code 判定，本轮第 1 名得玩家人数对应的分数，之后每名依次少 1 分。最后一名未猜中的
  玩家可以继续猜，也可以投降得 0 分并查看答案。每轮结束后所有玩家可以查看排名，同分并列。
  房主可以继续开启下一轮，或终止游戏并锁定排名。房间不预设轮数。
  若本轮只剩一人未猜中，房主也可以用 `next` 直接进入下一轮。服务端在同一事务内按投降结算前一轮，
  写入两条连续版本的投降、开轮事件和前一轮的发牌统计。新一轮通过公开的 `previousSurrender` 显示
  前一轮号、投降玩家 ID 和所持牌的编号与名称。
- `lobby → playing → between_rounds → playing … → finished`。等候或轮间允许退出，房主退出时由最早
  加入的在场玩家接任。轮间退出者的积分与 ID 留在排名中，原凭证失效。全部玩家在轮间退出时结算。
  房主在等候或轮间可用 `{action:"remove",playerId,version}` 移除任一其他在场玩家。等候时移除会立即释放席位和 ID，原凭证失效，玩家可重新加入并领取新凭证。轮间移除按轮间退出处理，保留积分。房主本人使用 `leave`。轮间名单由各视角的
  `standings` 在场成员随房间状态刷新，圆桌继续显示上一轮座位。
  每轮发牌只使用在场玩家，至少需要一人，发牌时的可用卡数须覆盖在场人数。服务端每次写入递增 `version`，拒绝旧版本操作。
- 等候、游戏中和轮间房间自上次成功写入房间状态起满 24 小时自动结算。查看、轮询和搜索不刷新活动时间。
  服务启动时补结算，运行时定期检查，过期房间不再接受加入或行动。系统结算保留已获得的积分，
  揭晓本轮卡片并保留原链接供房间成员查看结果，未完成轮次不写入卡池统计。
  `finishReason` 在超时和发布前批量结算时分别为 `inactivity`、`maintenance`，其他情况为 `null`。
- 每名玩家未猜中或投降前，本人视角的对应 `card` 为 `null`，其他座位返回 `CardInfo`。
  新一轮发牌时，每个座位的 `openingHint` 向全房间玩家和观战者公开，包含稳定的 `method` 和 `group`。
  `viewerOpeningHint` 另向本人返回 `candidateCount`。候选按本轮可发卡池统计，扣除同组的其他座位牌。
  提示与候选范围同当轮发牌一同持久化，轮询和重连沿用结果。尚无当轮座位时提示为 `null`。
  各座位的简写及本人候选区的提示可悬停或点击查看说明。
  已有提示时 `viewerCardKind` 为 `null`，旧轮次仍可用原卡片大类。
- 卡组、星级、属性、原始攻击力、等级／阶级／连接值、原始守备力、首发年代、字段与卡组、字段规模、
  卡框、攻守面板、攻守比较和光暗共 13 种方式。首发年代仅用于有首发年份的卡片。
  攻守比较把固定原始守备力不低于攻击力、固定原始攻击力高出超过 500、攻击力高出 1–500 或缺固定攻守、
  魔陷分别归为四档。连接归入缺固定攻守。
  字段规模在完整卡库中按基础字段编号归并子字段，同一张牌在同一基础字段只计一次。
  统计排除衍生物和九位及以上编号，相互关联的异画只计最小有效编号，规则同名卡分别计数。
  有字段的牌取成员最多的字段，按 1–15、16–25、26 张以上分档，使用 `distinct-field-*` 组号。
  有字段但各字段均无符合统计条件的成员时，仅使用其他可用方式。各档候选按房间卡池和已知座位牌计算。
  旧轮次保留原字段分档、说明口径和候选范围。
  发牌后按同一房间同一玩家的历轮开轮事件选择提示。最近一次收到的提示分组本轮禁用，
  其余可用分组按历史出现次数加权，出现 `n` 次的权重为 `1 / (1 + n)`。
  多种方式给出同组提示时历史合并计算。新加入的玩家从空历史开始。
  按候选数从少到多排列各人的可用提示，用全桌共享的随机分位抽取各人的候选数档位，
  档位内分别按权重选提示。同一分位使候选数尽量接近，并保留每人各组的抽取概率。
  房主遵循相同规则，房间列表只返回房间摘要。
- 观战响应公开猜中或投降的座位卡片及本轮实际猜测。系统自动或维护结算时，尚无本轮结果的座位保持隐藏。
  观战响应不含本人候选数及身份字段。轮间加入者在下次发牌时获得座位和提示。
- 行动玩家可用 `select` 同步候选牌，全房间成员可在 `currentGuess` 看到其 `{code,name}`。
  选牌不消耗行动，提交、跳过或投降后清空。提交猜测时 `lastMove.card` 记录猜的牌，
  跳过时 `lastMove.outcome` 为 `skipped`，房主代跳时 `lastMove.skippedBy` 为房主 ID。
  `viewerGuesses` 从本轮事件提取本人已提交的 `{code,name}`，`viewerWrongGuessCodes` 为其中猜错的编号。
  已猜错的牌标记并禁用选牌。普通模式服务端拒绝超出候选范围的牌，所有模式均拒绝重复提交猜错牌，错误码分别为
  `GUESS_CARD_OUTSIDE_HINT` 和 `GUESS_CARD_ALREADY_GUESSED`。新一轮清空猜牌记录。
- 统计仅在完整一轮结束时更新，避免通过公开数据推知正在进行的发牌。每次发出计一次出现，
  包括投降的牌。平均猜中回合按持牌者第几次轮到自己时猜中计算，跳过计一次轮到自己，仅纳入猜中记录。
  尚无猜中记录时 `averageGuessTurns` 为 `null`。统计按卡池和 exact code 分开累计。
- 管理员配置各池的默认优先级、成员与浏览方式。数据库保留卡池 ID、运营调整和历史统计。
- 旧版房间的完整卡库映射到内置卡池，临时卡池保存为独立卡池。从旧房间事件补算已完成轮次，
  并恢复正在进行的回合计数。已经结算的房间仍可查看结果。
- `400 BAD_PAYLOAD/GUESS_INVALID_POOL/GUESS_CARD_NOT_IN_POOL/GUESS_REMOVE_SELF`，`401 GUESS_AUTH_REQUIRED`，
  `403 GUESS_HOST_REQUIRED`，`404 GUESS_ROOM_NOT_FOUND/GUESS_POOL_NOT_FOUND/GUESS_PLAYER_NOT_IN_ROOM`。卡池重名、房满、
  ID 重复、阶段不符、非本人行动、版本已过期、人数不足以及提前投降均返回带相应 `GUESS_*` code 的 409。
- 创建卡池缺少管理员凭据返回 `401 AUTH_REQUIRED`，无效的管理员凭据返回 `401 ADMIN_TOKEN_REMOVED`。

### 2.7 Draw & Guess 小游戏

网页入口为 `/games/dg/`，房间链接为 `/games/dg/:roomId`。共用 §2.6 的 `guess_pools`、卡库、卡图和搜索，
直接通过 `/games/guess/pools` 选择或管理卡池。房间和追加事件存入同一应用 SQLite 的 `dg_rooms`、
`dg_room_events`，按版本在同一事务中写入。经典模式正在绘制的画面保存在 `dg_live_drawings`。Draw & Guess 的行动独立计分。

以下路径位于 API 的 `/games/dg` 下。房间 ID 为八位十六进制。创建或加入时签发独立房间凭证，
玩家请求使用 `Authorization: Bearer <token>`。房间链接可匿名观战。

| 方法/路径 | 请求和响应 |
| --- | --- |
| `GET /rooms` | 公开列出最近最多 50 个未满的等候房间，摘要字段同 §2.6，另含 `mode` |
| `POST /rooms` | `{name,playerId,poolId,mode?,roundSeconds?,drawSeconds?,guessSeconds?,hintsEnabled?}`。经典模式（`classic`，默认）的 `roundSeconds` 默认为 180 秒，提示默认开启。接龙（`relay`）使用 `drawSeconds`、`guessSeconds`，各默认为 120 秒。时限可设为 10–600 的整数。返回 `{token,room}` |
| `POST /rooms/:roomId/join` | `{playerId}`，仅等候阶段可加入，返回 `{token,room}`。经典模式人数上限为 16 与有效卡数的较小值，接龙模式为 16。房主需至少两人才能开局 |
| `GET /rooms/:roomId` | 公开房间状态。带有效凭证时额外返回 `viewerId` 和本人可见的轮内数据。包含 `version`、`serverNow` 和当前阶段的 `deadlineAt`（Unix 毫秒）、房间设置、房主、总积分以及 `turn`（经典）或 `relay`（接龙） |
| `GET /rooms/:roomId/drawing/:turn` | 公开获取当前轮已定格的画作 `{strokes}`，其余情况返回 404。每笔为 `{color,width,points}`，颜色为六位十六进制 RGB，粗细为 2、5、10 或 18，坐标为 800 × 600 画布内的整数对。每幅最多 500 笔、10,000 个点 |
| `GET /rooms/:roomId/drawing/:turn/live` | 公开读取经典模式正在绘制的画面 `{revision,strokes}`。空画布的初始版本为 `null` |
| `POST /rooms/:roomId/drawing/:turn/live` | 仅当前画手可在绘画时更新，传 `{baseRevision,revision,strokeIndex,pointIndex,strokes}`，返回 `{revision}`。两种版本号均使用 UUID，`baseRevision` 可为 `null` |
| `GET /rooms/:roomId/drawing/:turn/stream` | 公开订阅经典模式的画面 SSE。连接和重连时发送 `snapshot`（画面快照），随后发送 `drawing`（画面更新）。画面定格时发送 `closed`，流中仅含画面数据 |
| `GET /rooms/:roomId/cards?q=&page=` | 玩家凭证必需。在房间卡池内沿用 §2.6 的精确编号、结构化筛选、排序与分页 |
| `POST /rooms/:roomId/action` | 房主 `start`，等候玩家 `leave`。经典和接龙等候阶段的房主均可用 `{action:"remove",playerId,version}` 移除任一其他在场玩家。经典模式猜测者 `guess` 另传 `{turn,code}`。经典模式揭晓后，房主以 `next` 开下一轮或 `finish` 结束游戏，两者均另传 `{turn}`。接龙操作见下文。返回本人房间状态，退出返回 `null` |

- 等候房移除操作在同一事务中校验房主身份、等候阶段和名单版本，写入 `remove` 事件并释放席位和 ID。旧凭证立即失效，玩家可重新加入。普通玩家返回 403，旧版本或已经开局返回 409，目标缺席返回 404。房主本人使用 `leave` 退出。

- 经典模式为 `lobby → drawing → reveal → drawing … → finished`。每轮 `drawing` 内实时绘画与猜测共用一个倒计时。
  开局随机排列画手顺序，保存后按该顺序循环，每圈每人画一次。旧房间完成当前一圈后随机排定后续顺序。
  从有效卡池随机抽取精确编号，抽完一遍后重新抽取。等候房主退出时由最早加入的在场玩家接任。
  当轮进行中，只有画手的响应含答案。画布的撤销可恢复上一次清空前的画面，所有玩家和观战者实时看到画笔、撤销与清空。
  画面更新从 `strokeIndex`、`pointIndex` 指定的位置起替换后续笔画。下标从 0 开始，`pointIndex` 大于 0 时保留该笔的前缀并延长该笔，
  `pointIndex` 为 0 时可用空 `strokes` 删除后缀。画面上限同时适用于拼接结果。版本过期返回 `409 DG_STALE_DRAWING`，
  最近一次成功更新的版本可安全重试。画手的两次更新至少间隔 80 毫秒，过快返回 `429 DG_DRAWING_RATE_LIMIT`。
- 非画手可以在本轮时限内猜测。同一玩家两次提交须间隔至少一秒，过快返回
  `429 DG_GUESS_RATE_LIMIT`。猜错后可继续提交。同一轮多个玩家的猜测按服务端事务写入顺序判定，
  猜中得分为猜测人数减去此前猜中的人数，画手每有一人猜中得 1 分。本人猜中后停止提交，猜测超时未中得 0 分。
- 到时或全员猜中后定格画面、揭晓答案并结算本轮。揭晓时 `deadlineAt` 为 `null`，等待房主开启下一轮或结束游戏。后续各轮累计积分。
- 提示开启时，从 §2.6 的分组中随机选择一个能缩小范围的提示，本轮过半才对外返回其方式、分组和候选数。
  怪兽可提示原始攻击力、原始守备力、等级／阶级／连接值或首发年代。连接怪兽的提示只使用有对应数值的分组。
  魔法和陷阱可提示字段规模或首发年代。旧轮中超出这些范围的已保存提示隐藏。
  `turn.hintAt` 为提示时间的 Unix 毫秒值，供界面显示提示进度。
  猜测和搜索仍可使用整个房间卡池。若卡池内没有能缩小范围的分组，本轮没有提示。
- 时间由服务器执行并持久化，重启后继续处理到期的阶段。等候房间最后一次写入后 24 小时过期。
  旧经典房间中正在进行的轮次沿用已保存的截止时间。旧 `guessing` 阶段可猜到该截止时间，之后统一进入揭晓。
  旧配置的两项默认时限映射到 180 秒，自定义时限按总秒数换算，上限 600 秒。
- 缺失或无效的玩家凭证返回 `401 DG_AUTH_REQUIRED`，无操作权限返回 403，阶段、轮号、重名、人数或房间容量冲突返回 409。
  格式错误返回 `400 BAD_PAYLOAD`，猜测超出有效卡池返回 `400 DG_CARD_NOT_IN_POOL`，房间或当前画作不存在返回 404。

#### 接龙模式

- 接龙卡池至少有 3 张有效卡。`lobby → relay → relay_reveal → relay … → finished`，已有未保存 `mode` 的房间按经典模式读取。
  每轮为每个座位开一条接龙，给各玩家私下发 3 个不同编号的候选卡名。首棒所有玩家同时在 `drawSeconds` 内任选一张并提交画作。
  提交前可撤销清空，恢复清空前的画面。
  之后画作传给下一座位猜卡，猜到的卡名传给再下一座位作为画题。偶数棒猜卡，使用 `guessSeconds`，奇数棒画画，使用 `drawSeconds`。
  每棒提交齐全或时限到达后统一换棒。一轮进行不超过玩家人数的最大偶数棒，偶数人时停在起始画手前一位，奇数人时停在前两位，末棒均为猜卡。
- `relay-submit` 传 `{action,round,step,code?,drawing?}`，轮号、棒号均从 1 开始。
  首棒提交选定的 `code` 和 `drawing`，猜卡棒只提交猜测的 `code`，后续画画棒只提交 `drawing`。接受后锁定该玩家本棒结果。
  首棒超时使用发到的第一个候选词，未提交的猜测、画作留空。猜卡棒收到该链上最近一幅已提交的画。
  后续画画棒收到最近的猜测卡，没有已提交的猜测时收到起始词。无画可猜时仍可提交卡名续接，猜测不计分。
- 进行中 `relay` 状态包含 `kind: 'active'`、`round`、`step`、`stepCount`、`action`、`submittedCount`、`viewerSubmitted`、`choices`、`prompt` 和 `hasIncomingDrawing`。
  `action` 为 `opening`、`guess` 或 `draw`。首棒候选 `choices` 和后续画题 `prompt` 只返回给当前接收者，收到的画也由当前猜卡者凭证读取。
  猜测结果在换到下一棒画画时作为画题提供，对错和积分在该链揭晓时公开。接龙不使用半程提示。
- 所有棒完成后按入座顺序揭晓接龙。`relay` 状态为 `{kind:'reveal',round,revealedCount}`，首条链立即揭晓，
  房主以 `relay-reveal`（另传 `{round,chain}`，`chain` 为当前已揭晓条数）揭晓下一条。每条链展示原始词、每棒画作、
  画题、猜测及对错。每次猜中所收到画作的画题 exact code，猜测者和画作作者各得 1 分。积分在对应链揭晓时入账。
  各玩家公开分项 `relayPoints.guesses/drawings` 及总分。全部揭晓后，房主可 `relay-next` 开新一轮并累计积分，或
  `relay-finish` 结束，两个操作都另传 `{round}`。揭晓阶段 24 小时无操作时揭晓余下各链并结算。
- 已经开始的旧轮继续使用原有规则。首棒之后仍为 `combined`，每棒同时猜卡和重画，按原始卡计分。
  旧轮可继续揭晓，开始下一轮时切换至交替玩法。

| 接龙读取路径（`GET`，位于 `/rooms/:roomId` 下） | 响应 |
| --- | --- |
| `/relay/:round/incoming/:step` | 当前猜卡者凭房间 Bearer 读取收到的画 `{strokes}` |
| `/relay/:round/chains/:chain` | 公开读取当前轮已揭晓的链，包括 `answer`、各棒的玩家、`action`、`prompt`、画作标记、猜测及对错 |
| `/relay/:round/chains/:chain/drawings/:step` | 公开读取当前轮已揭晓链内的一幅画 `{strokes}` |

## 3. cube API ↔ srvpro

### 3.1 `POST /cube/create_room`

请求的关键结构：

```json
{
  "room_name": "CUBE-01a2b3c4d5e6f7",
  "request_id": "t:1:m:10:01a2b3c4d5e6f7",
  "hostinfo": {"mode": 1, "rule": 5, "lflist": -1, "duel_rule": 5,
    "start_lp": 8000, "start_hand": 5, "draw_count": 1, "time_limit": 180},
  "deck_size": {"main_min": 40, "main_max": 60, "extra_max": 30, "side_max": 30},
  "players": [{"player_id":"alice","name_vpass":"alice"}, {"player_id":"bob","name_vpass":"bob"}],
  "cube_decks": {
    "alice": {"main": [123], "side": [], "filename":"cube-deck-1-alice-20260809120000"},
    "bob": {"main": [456], "side": [], "filename":"cube-deck-1-bob-20260809120000"}
  }
}
```

`filename` 的 timestamp 取该 match 的 `startedAt`（旧状态缺失时取已锁定卡组的
`lockedAt`），由服务端在对局生成时固定。房间建立重试或玩家重新加入同一房间不得
按当前时间重新命名，以保证一场对局每名玩家只对应一个同步卡组文件。

`room_name` 是 `CUBE-` 加 14 位 base36 稳定摘要，总长 19 个 ASCII 字符，以兼容
标准协议的 `pass[20]`；match 归属由 API 按数据库中的精确值反查，webhook 不解析
其中的 tid/round/table。成功返回 `{ok:true,room_name,port}`。`room_name`/`request_id` 与规范化请求指纹共同
保证重试幂等（并发重试也等待同一宿主）；同名不同请求或 request id 复用返回 409。srvpro 会强制 `no_check_deck=true`、保存
replay，并等待宿主端口，超时返回 `ROOM_TIMEOUT`。请求体最大 1 MiB；玩家数为
2--4，字符串/卡号/hostinfo/deck size 均在建房前严格校验。

### 3.2 `GET /cube/room_status`

query `room_name`；返回 `established`、`port`、数值 `duel_stage`、登记玩家的
connected/pos、按 Cube player id 映射的 scores 和 `finished`。

### 3.3 `POST /cube/close_room`

body `{room_name}`。srvpro 调用 `room.delete()`；结果 webhook 仍会按配置发送。

### 3.4 `POST /cube/result` webhook

srvpro 发送精简的 `room_name/start/end/players/first/wins`；每个 player 只含
结算所需的 `player_id/name_vpass/score`，不携带 deck、history 或 replay。cube API
要求相同 API key，按 room name 幂等记录，成功响应 `{ack:true}`。未知 room、
非法/超界比分会拒绝或标记房间故障，不能写入异常积分；重复结果不重复结算。

## 4. srvpro ↔ ygopro

### 4.1 宿主参数

```text
1..12 传统参数
13    --cube-deck-limits
14    main_min
15    main_max
16    extra_max
17    side_max
18..  replay seed（如有）
```

显式 marker 仅 Cube 房间追加；四项必须是 `0--250` 的十进制整数且
`main_min<=main_max`，缺失或非法时宿主拒绝启动。旧的第 13--16 项纯数字布局继续
兼容。seed 解码长度必须精确，非法 seed 被忽略并记录不含 secret 的诊断。

### 4.2 `STOC_CUBE_DECK (0xA)`

消息 body 为 `uint32 main_count`（含额外）、`uint32 side_count`、code 数组，
后接可选 `uint16 filename_len + ASCII filename`。玩家 `player_id/name_vpass` 必须为
1--19 位可打印 ASCII 且不含 `$`，对应 `CTOS_PlayerInfo.name[20]` 的协议上限。安全文件名必须匹配
`cube-deck-<tid>-<pid>-<timestamp>`；客户端写 `.ydk`、选择并锁定。旧客户端
忽略新增消息，但仍可由 srvpro 开局覆盖。

### 4.3 长 JOIN_GAME

标准 48 字节消息不变。扩展包为 8 字节头 + UTF-16LE NUL 结尾密码，最长 255
个 UTF-16 code unit；srvpro 验证长度/对齐/NUL/尾部零值，失败即取消加入，不能
使用被截断的 `pass[20]`。

## 5. 卡牌元数据与错误码

`CardInfo` 字段：`code/name/type/desc/level/lscale/rscale/linkMarkers/race/`
`attribute/atk/def/alias/aliasName/aliasKind/setCodes/setNames`，已收录首发年份时返回 `releaseYear`。name/code 是 exact 卡表行。
比赛玩家的 `GET /t/:tid/cards` 还返回 `deckCopyKeys: { artwork, rulesName }`，分别对应
全库异画组代表编号和规则同名编号，用于构筑份数校验。`deckIssues` 的 `name_limit`
可携带本次触及的 `copyLimit`。猜卡高手模式按 §2.6 的异画关系合并。卡池、搜索、状态和详情保留精确编号。
name 的显示值优先来自 `server.card_names_json` 中的 `sc_name` → `md_name` → `jp_name` → `cn_name` → `en_name`；
若这些字段均为空或映射缺失，异画卡先尝试原版 alias 的名称映射，最后回退到 exact code 对应的 CDB `texts.name` 原名。
`aliasKind` 为 `artwork`（异画）、`rule`（规则同名）或省略（无有效 alias）。按 YGOPro 原生约定：非零且非自身 alias、编号差绝对值小于 20 为异画，但编号 5405695 始终按规则同名处理。异画继承原版映射的搜索别名；规则同名卡不继承目标卡名。异画详情显示“异画版本”，规则同名显示“规则同名”；保留各自 exact code、卡图、效果和抓位统计。
`cn_name`、`sc_name`、`md_name`、`nwbbs_n`、`cnocg_n`、`jp_ruby`、`jp_name`、`en_name`
以及 CDB 原名均加入搜索索引。`TYPE_TOKEN`
（衍生物）记录不出现在用户搜索结果，也不能进入主卡池或候选池。
可选 `pickStats: {poolId,poolName,averagePickPosition,averagePickPercentage,packCount,
tournamentCount,sampleCount}[]` 按 exact code 返回；抓位从 1 开始，百分比按每个牌包
的实际卡数归一化（末堆按实际大小），只统计完整抽取且比赛名不以 `test` 开头的现存
卡池比赛，前端显示抓位和百分比两位小数，并显示参与统计的牌包/比赛数。统计按
`cardPoolId`，删除卡池后不再产生统计。
`CardVisibilityStatus` 为 `not_in_pool | dropped | picked | other_picked | seen | unknown`。
`seen` 只表示玩家在某次选牌前实际看到过仍存在的卡；已被前位玩家拿走的卡不会
因为同属一个牌堆而自动标记为 seen。构筑阶段的 `dropped` 表示初始排除，
`other_picked` 表示其他玩家已选。
卡池搜索另使用 `PoolMembershipStatus`：`not_in_pool` 表示主卡池和候选池均无，
`in_pool` 表示已在主卡池，`in_candidate` 表示已在候选池。每个主卡池绑定一个
`candidate_codes_json`（默认空数组），候选 code 按 exact 编号去重并保留追加顺序，
不按 alias 合并。候选新增需要 `X-Tournament-Id`、`X-Player-Id`、`X-Token`，可使用
任意比赛的 active 玩家身份；这些凭据不得出现在 URL 或请求 body。主卡池更新会在同一
事务中移除被晋升的候选 code，并返回 `candidateRemovedCodes`，候选数据不会自动进入
比赛牌堆。

常用错误：

| code | 含义 |
| --- | --- |
| `AUTH_REQUIRED` | token/admin/create-user 凭据缺失或无效 |
| `WRONG_PHASE` / `FROZEN` | 当前阶段或冻结状态不允许 |
| `BAD_DISPLAY_NAME` | 显示名称为空、过长或包含控制字符 |
| `NOT_YOUR_TURN` / `CARD_NOT_AVAILABLE` | 选牌状态冲突 |
| `DECK_INVALID` / `WRONG_ZONE` / `CARD_NOT_IN_POOL` | 构筑不合规 |
| `PACKCOUNT_NOT_MULTIPLE` | 牌堆数违反 `evenPackCount` |
| `NO_VALID_PAIRING` | 瑞士无法生成无重复对手的完整配对 |
| `PAIRING_SEARCH_LIMIT` | 瑞士回溯达到时间/节点保护上限，HTTP 503，可重试或调整赛制 |
| `RESULT_ROUND_LOCKED` | 后续轮已存在，历史赛果只能通过回溯修改 |
| `REVERT_BASELINE_UNAVAILABLE` | 旧比赛缺少目标时点的可信配置基线，HTTP 400，不能安全回溯 |
| `FORMAT_LOCKED` / `BAD_MATCH_FORMAT` | 赛制已锁定或参数非法 |
| `POOL_EXISTS` / `POOL_NOT_FOUND` / `BAD_POOL_IMPORT` / `BAD_POOL_NAME` / `POOL_IN_USE` | 卡池操作错误；`POOL_IN_USE.details.tournaments` 列出仍在使用该池的比赛 |
| `BAD_CREATE_USERNAME` / `CREATE_USER_EXISTS` / `CREATE_USER_NOT_FOUND` | 创建权限用户错误 |
| `INVALID_API_KEY` / `SRVPRO_ERROR` | srvpro 连接或鉴权失败 |

## 6. 配置来源

根 `config.yaml`（`CONFIG_FILE` 可覆盖）字段包括：

```yaml
admin: {super_token: "..."}
srvpro: {url: "http://127.0.0.1:7922", api_key: "...", host: "127.0.0.1", game_port: 7911}
server: {port: 3001, db_path: "data/cube.sqlite", cards_cdb: "...", card_names_json: "assets/ygocdb_cards.json", strings_conf: "...",
         allowed_origins: ["http://localhost:3000"], allow_insecure_defaults: false}
pics: {ygopro_root: "", avif_dir: "assets/pics_avif"}
```

相对路径按配置文件目录解析。`assets/` 不被 Git 追踪，卡库、脚本和卡图必须由
部署环境单独提供。

## 7. 资源发布契约

卡片资源发布不通过 REST 修改比赛状态，而由
`scripts/update-card-resources.sh` 生成 `resource-manifest.json` 并原子安装到
运行时目录。清单至少包含上游仓库/ref/commit、cards.cdb SHA-256/字节数/代码
数、script Lua 文件哈希、AVIF 文件哈希和图片归档 ETag。服务启动时只读取同一
版本的 `cards.cdb`、`strings.conf` 与 `script/`；卡图 API 仅暴露低清 AVIF，原始
`pics/` 不属于发布包。

资源发布必须在维护模式完成，远程锁和 SQLite `integrity_check` 通过后才能切换。
验收至少包括 `/api/health`、首页引用的静态 JS/CSS 状态码与 MIME、srvpro 协议
探针和宿主 `ldd`。任何校验失败都保留失败目录和备份，并恢复上一版资源；脚本不
自动恢复数据库或强制覆盖 Git 冲突。

## 8. 网页对战协议 v1

链路为浏览器 → `/duel/ws` WebSocket（外部 `/api/duel/ws`）→ Cube API → srvpro → 现有宿主。`web_duel.enabled` 默认 false。

- `POST /t/:tid/matches/:mid/duel-session`：玩家三要素，校验本人活动对局，返回 `{version:1,ticket,expiresAt,wsPath}`；票据 30 秒有效、仅消费一次。
- `POST /public/t/:tid/matches/:mid/watch-session`：匿名只读公开观战票据，是三要素鉴权的显式例外；不返回房间口令。
- WS 首帧 `{type:"auth",version:1,ticket}`，5 秒内完成；服务端 `{type:"session",generation,role}`。之后下行二进制为单个完整 YGOPro 帧（uint16 LE 长度含 opcode，不含长度本身）。
- 公开观战加入时先下发 `{type:"snapshot",state}`（共享协议包 `DuelState`），其后按顺序应用二进制帧；不含非公开身份。
- 服务端 `{type:"prompt",id}` 给出交互代次；客户端 `{type:"action",id,opcode,data:number[]}`，仅允许 RESPONSE/HAND_RESULT/TP_RESULT/UPDATE_DECK/HS_READY/HS_NOTREADY/HS_START/SURRENDER，角色、阶段及长度必须验证，RESPONSE 为 1–256 字节。初始握手和 TIME_CONFIRM 由网关执行。断连重新申请票据，同身份新连接接管旧连接。
- 只读观众不接受任何 action；SSE 不携带任何对战卡牌内容。内部 `GET /cube/web-stream?room_name=...&view=public` 与 `GET /cube/web-replay?room_name=...` 必须验证 X-Cube-Api-Key，输出 NDJSON `{t,frame:base64}`；录像仅在 Cube 侧确认 tournament finished 后对外提供。
- `GET /public/t/:tid/matches/:mid/replay`：tournament finished 后匿名全知录像，含版本、消息、完整性标记与卡片元数据；之前返回 403。禁止缓存。新对局保存，不导入历史 yrp。
- `POST /admin/t/:tid/matches/:mid/replay/delete`：有比赛管理权的管理员清理录像，活动房间禁止清理。
- `POST /public/duel/cards {codes}`、`/public/duel/descriptions {ids}`（各最多 256 项）及 `/public/duel/declare {q,opcodes}`（文本最多 100 字、指令最多 255 项）只提供卡片数据库信息。
- 内部 `GET /cube/web-player?room_name=...&player_id=...` 使用 X-Cube-Api-Key，返回当前卡组供网关重连换备恢复；不对浏览器开放。录像响应包含归档时卡片文本、效果描述、消息时间与状态快照；不使用当前资源替换历史文本。

录像使用 srvpro 私有追加日志，与公开流分文件保存；故障标记 incomplete。比赛回溯撤销现有会话并关闭后续录像访问；已下载的文件无法撤回。所有旧二进制协议结构保持不变。

### 8.1 独立网页房间

`/duel` 和 `/duel/decks` 不依赖比赛身份。以下是匿名入口的明确例外，仍受 Origin、输入大小和连接上限约束：

- `GET /public/duel/search?q=...`：全卡库搜索（最多 100 字查询），排除衍生物，返回最多 100 项元数据。
- `GET /public/duel/search/page`：卡组构筑用分页搜索，沿用猜牌的查询、结构化筛选和分页结构。
  `sort` 可为 `relevance`、`level`、`attack` 或 `name`，对完整命中集合排序后分页。
- `GET /public/duel/options`：返回 srvpro 当前禁限卡表索引与名称。接口保留宿主两处资源加载产生的全部原生索引；网页下拉菜单按名称、环境、生效日期和完整限制映射合并完全相同的选项，不重编号。同名但限制不同的表不能合并；若当前选中的原生索引属于重复项，菜单保留该项以维持当前规则选择。
- `POST /public/duel/join`：`{name,password,options,deck:{main,extra,side}}`，选项字段为 `mode(0单局/1比赛),lflist,rule,duelRule,timeLimit,startLp,startHand,drawCount,mainMin,mainMax,extraMax,sideMax,noCheck,noShuffle`。密码映射同一个内部房间，首位创建者决定规则；后续加入返回已有规则。返回 `{credential,room,options}`；短期 credential 仅保存当前标签页，用于刷新重连，不能用于 Cube 身份。
- `POST /public/duel/session {credential}`：换取现有单次 WS 票据。后续操作沿用 §8，卡组由网关上传，房主/准备状态由原生宿主决定。
- 私有 `GET /cube/standalone-options`、`POST /cube/standalone-room {room_name,hostinfo}`：X-Cube-Api-Key 鉴权，通过同一个 srvpro Room 构造器创建普通房间，不绑定 Cube 卡组与结果。
- 独立 Duel 卡组保存在浏览器 IndexedDB（`ygocube-duel-decks`），不随 HTTP 请求发送，不再受旧版 8 副 / cookie 大小限制；仍按区域最多 200 张、合计最多 500 张校验。首次读取迁移旧 `yc_dueldeck_*` cookie，事务提交后才删除 cookie；迁移标记避免旧标签页残留 cookie 覆盖修改或复活已删除卡组。写入失败必须显示错误，不伪报保存成功；异步保存期间的新编辑保持未保存状态。提供查看、编辑、导出和删除。存储按浏览器与站点隔离，清除站点数据会删除卡组，应保留 YDK 导出备份。

### 8.2 独立测试部署隔离

独立 Web 可构建 `NEXT_PUBLIC_API_BASE=/duel-api` 与 `NEXT_ASSET_PREFIX=/duel-assets`；默认分别仍为 `/api` 与无前缀，旧 Cube 不变。独立 API 的 `server.host`、srvpro 的 `bind_address` 可指定 `127.0.0.1`，未指定时保持原监听行为。公网仅开放 `/duel`、`/duel/*`、专用静态资源、公开独立对战 API、卡图及 WSS；不开放该实例的 Cube 管理/比赛 API。现有 Cube 继续使用原房间流程和原生客户端。

### 8.3 房间 URL、重连与公开观战

房间 URL 为 `/duel/room/:room`，`:room` 沿用房间密码的服务端 HMAC（`W` 加 18 位十六进制）。链接是房间访问凭据，与密码等价；页面提示仅向参与者分享。

- `POST /public/duel/resolve {password}` 与 `GET /public/duel/rooms/:room` 返回已有房间的 `{room,url,options,players:[{id,connected}],finished}`，不包含私有昵称后缀、卡组或会话凭据。
- `POST /public/duel/join` 增加可替代 password 的 `room`；`reconnect:true` 时凭房间链接和已登记 `name` 恢复原卡组与席位，不重新上传卡组。正在连接的 ID 仅可用相同 credential 接管，否则拒绝 `PLAYER_CONNECTED`，避免观战者误踢玩家。重复 ID 的普通加入返回 `PLAYER_ID_EXISTS`。
- `POST /public/duel/watch {room}` 返回只读会话凭据。WSS 下行仅转发 srvpro 的公开观战帧，过滤原生录像与卡组推送，任何上行 action 均断开。支持中途观战；依赖 srvpro `cloud_replay.enable_halfway_watch`。
- 独立玩家初始/换备卡组和内部重连凭据保存在独立数据库 `standalone_duel_players`，24 小时过期。该表不进入 Cube SSE 或任何公开元数据。

### 8.4 场地区域选择

MSG_SELECT_PLACE / MSG_SELECT_DISFIELD 的可选区域直接映射到场地按钮，不在侧栏列选项。掩码低 16 位为选择者、高 16 位为对手；响应仍为实际 controller/location/sequence 三元组。单区域点击立即提交，多区域可反选，选满自动提交；count=0 提供取消。共享额外怪兽区的双方镜像坐标共用一个点击目标，观战/回放不提供操作。

### 8.5 协议与界面修正

MSG_CONFIRM_CARDS(31) 布局为 player、skip_panel、count、count 个 code/controller/location/sequence，不能与 DECKTOP/EXTRATOP 共用头部。换备界面按卡片类型拆分主卡组、额外卡组、备选卡组，发送时 main 仍合并主卡与额外，保持原生协议。场地中央阶段按钮只发送宿主当次允许的 battle/main2/end 动作。网页仅提供中文界面。srvpro reconnect.wait_time 默认及部署配置统一为 1800000 毫秒，网页/原生客户端使用同一断线恢复策略。

### 8.6 卡片交互与展示

诱发确认按原生 SELECT_EFFECTYN 的描述 ID 进行格式化：200/221 使用区域与卡名，95/96/97/218/219/220 使用卡名；缺少参数时显示中文兜底，不显示 printf 占位符。详情动作绑定 controller/location/sequence/sub 对应的具体卡片，不聚合同名卡。动画仅消费已收到的连锁消息，不延迟或生成协议响应，不增加可见卡片信息。场地使用七列等宽网格；额外怪兽区占第三、第五列，对齐主怪兽区第二、第四格。

### 8.7 独立房间保活与交互规则

独立房间已连接玩家不受 srvpro 五分钟 TCP 空闲清理；WebSocket 心跳负责检测失联，比赛断连仍按 30 分钟保留。独立宿主追加 `--web-action-time` 参数启用有效响应加时：宿主确认主动指令或发动连锁响应非 RETRY 后每次增加 2 秒，选区域/对象等后续步骤不重复增加，洗手牌、取消连锁、阶段跳转及可反复选择/取消的操作不增加；旧 Cube 和传统启动参数不变。选择提示只供下一次选择消费，不能沿用到后续指令菜单。

连锁编号在对应卡片上显示，卡片悬停详情固定在右下角；换备默认仅卡图。怪兽格改为正方形，攻守卡图尺寸相同。阶段栏在场地顶部，双方半场之间只保留共享额外怪兽区。

### 8.8 场地操作入口、公开选卡与胜负展示

前端普通卡片统一尺寸并按可用视口高度布局，详情预览独立放大。command/chain 中带 ref 的操作在对应卡片/区域入口展示，不再汇总到侧栏；多选保留原始 index，允许直接点击场上目标。提示 code 为零时只能从当前视角已经可见的对应实体补全显示，禁止推测对手隐蔽区域。

MSG_CHAINING 保留当前实体 ref 与原始发动位置 originRef，并在短动画队列结束前维持视觉标记。MSG_WIN 的第二字节保存为 winReason，展示投降、基本分、无卡可抽、超时、断连及特殊胜利原因；不改变任何线协议。固定详情区属于局内布局，换备详情在模态框之上贴近卡片显示。

### 独立房间的原生客户端互通与连锁确认

- 独立 srvpro 配置 `modules.cube.web_public_url`（例如 `https://host/duel`）时，为非 Cube 房间提供网页别名：已有 `W` + 18 位十六进制名称保持不变，其余以共享 API key 对完整原生房间密码做 HMAC-SHA256，取前 18 位并加 `W`。禁用配置时不对普通原生房间启用别名；Cube 房间始终排除。
- 私有 `/cube/standalone-info`、房间状态/观战和原生 JOIN_GAME 均将别名解析到同一个实际房间。网页输入别名或原生密码均加入该房间，不复制宿主、不覆盖已建立的规则。房间页面 `nativeConnection` 返回 `{host,port,password}`；原生密码保留完整规则前缀。`modules.cube.web_native_host/port` 配置公开地址，私有 HTTP 仍绑定回环。
- 原生加入成功后的房间服务器消息给该参与者发送网页链接与密码，不向其他房间广播。独立原生入口默认使用 17911，不改变 Cube 的 7911 入口。
- 可选 SELECT_CHAIN 有候选动作时先显示居中确认；确认响应后才能选择动作，仍能取消并发送原生 `-1`。不响应直接发送 `-1` 转移优先权。强制连锁不提供跳过；默认无可用动作自动跳过。确认状态绑定服务端 prompt ID，新提示必须重新确认。

### 先行卡目录索引

卡片服务读取 `server.cards_cdb` 后，按文件名顺序加载同级 `expansions/*.cdb`，同编号后加载者覆盖，保持与 Linux 宿主一致。原始卡库不合并、不修改；搜索、卡池、候选池、卡组校验和对局元数据共用此索引。名称继续按 exact code 外部映射优先、扩展库原名兜底，衍生物仍禁止搜索及入池。每次 API 启动原子重建完整索引，移除已撤回扩展卡。低清卡图生成输入须包括已安装 expansion 的图片。对局描述 ID（code × 16 + slot）与录像效果选项文字同样按扩展库覆盖读取。搜索索引和查询均使用 NFKC，兼容全角字母及符号。

### 8.9 房间内选卡组与对局信息

- `POST /public/duel/join` 的 `deck` 改为可选，缺省为空卡组，允许先建房/加入；旧调用携带卡组仍兼容。主卡/额外按 CDB 类型重新分类，副卡保持原区。
- 独立玩家在 lobby 未准备时可通过既有 action opcode=2 更新卡组，按房间真实规则校验，返回 STOC_CUBE_DECK 和 `{type:"accepted",opcode:2,stage:"lobby"}`；准备后先取消准备。Cube 玩家不开放此路径。换备仍执行原卡总集合及 main/extra/side 数量守恒校验。
- 卡组错误保持 `INVALID_DECK` code；REST 通过 `details.reason`、WebSocket 通过 `message` 提供中文原因；数量错误含实际数目及允许范围，未知卡/衍生物包含卡号。空卡组不能准备。
- 展示/连锁历史仅记录协议已向当前视角公开的卡号；新局清空历史，换备保留上一局结果与原因。里侧除外不得向对手显示此前已知卡号。除外和额外区域显示总数(表侧数)。
- 计时以每个 TIME_LIMIT 包的接收时刻为锚点（相同数值也更新），响应确认冻结已消耗时间，后台恢复时按实际经过时间刷新，不按渲染/提示计数。
- 无头宿主在 UPDATE_DECK 后自动准备：lobby opcode=2 只在代理持久化选中卡组；点击准备 opcode=0x22 才将卡组发送到宿主。等待宿主准备状态确认期间也锁定改卡组，避免竞态；进入比赛后的重连继续发送原始卡组进行 srvpro 身份比对。

### 8.10 卡片详情与禁限提示

CardInfo 增加可选 aliasName：alias 对应 exact code 的显示卡名，查不到时为空字符串。Cube 与 Duel 构筑共用完整类型、属性、种族、等级/阶级、刻度、连接标记、字段及规则同名详情；Duel 不显示抓位统计。

GET /public/duel/options 与私有 /cube/standalone-options 的 lists 每项为 `{id,name,limits,format?,effectiveDate?}`。`format` 为 `OCG`、`TCG` 或 `SC`；`effectiveDate` 为 `YYYY-MM-DD`。`limits` 的键为不带前导零的十进制 uint32 卡号，值为 0/1/2；未列出为 3，无限制为空映射。索引严格遵循宿主先 `expansions/lflist.conf` 后根 `lflist.conf` 的全部表头顺序，包括非日期自定义表，不排序、不去重。Duel 构筑默认选已生效且日期最新的 OCG 表，允许切换，卡图左上角显示禁/限/准限；按 YGOPro 使用 alias（非零时）查表。构筑选择不改房间规则，建房所选索引由原生宿主执行。

禁限表名称中的日期使用上游 `lflist.conf` 的日历日期，与服务器时区无关；只有年月的表头按该月 1 日显示。例如 `!2026.10` 显示为 `2026.10.01 OCG`，`!2026.9 TCG` 显示为 `2026.09.01 TCG`。时区转换不能将名称移到前一天。

简体中文环境使用官网单独发布的官方卡表，表头为 `!YYYY.MM.DD SC`，显示为 `YYYY.MM.DD 简体中文 / SC`；不能由 OCG 表翻译或按卡片语言推导。审计快照存放在 `config/banlists/`，标准资源准备在固定上游卡表末尾追加经校验的 SC 表，并向两处运行时 `lflist.conf` 安装相同内容。卡片范围 `rule=2` 与禁限卡表是两个独立选项：前者控制简体中文已发行卡，后者控制同名卡投入数量。

### 8.11 战斗数值与攻击日志

- 共享协议模型 `Card` 显式声明可选数字字段 `status`、`baseAtk`、`baseDef`，对应已支持的 QUERY_STATUS、QUERY_BASE_ATTACK、QUERY_BASE_DEF；缺失表示当前视角尚未收到该字段，不补零或推测。隐蔽查询清理时仍移除这些字段。
- `MSG_BATTLE(111)` 沿用原生布局：攻击者 controller/location/sequence/第四字节、int32 ATK、int32 DEF、uint8 战斗标志，随后为相同布局的目标。完整校验后只更新对应已存在卡片的 `atk` / `def`，保留有符号数值；不创建缺失卡片，不改变 `code`、`position`、基础数值或展示记录。目标 location=0 表示无卡片目标。第四字节和战斗标志仅消费，不用于推断身份、翻面或移除卡片；保留原有 `event:111:<原始负载字节>` 日志。
- `MSG_ATTACK(110)` 的日志在原三段之后追加一段：`attack:<attackerCode>:<targetCode>:<direct>`。原卡号位置不变，仍按当前视角屏蔽隐蔽卡号；`direct` 仅由消息中的目标 location 判定，0 为对卡片攻击，1 为直接攻击。因此未知里侧目标记为 `attack:<attackerCode>:0:0`，直接攻击记为 `attack:<attackerCode>:0:1`。读取旧三段日志时，缺少 direct 表示未知，不能仅凭 targetCode=0 判定直接攻击。
- 此处仅补全现有消息的模型更新与本地日志语义，不改变任何二进制线协议、WebSocket 消息封装或 API 路由。

### 8.12 墓地查看限制（CARD_QUESTION）

- `MSG_PLAYER_HINT(165)` 按原生布局读取 uint8 player、uint8 hintType、uint32 value。`CARD_QUESTION=38723936`（以 `ygopro/gframe/client_field.h` 为准）且 hintType 为 `PHINT_DESC_ADD(6)` 时，设置 `DuelState.graveLocked[player]=true`；`PHINT_DESC_REMOVE(7)` 时设为 false。重复 ADD/REMOVE 与原生一致，按布尔开关处理，不做引用计数；其他提示保留原有日志，不改变锁。
- `graveLocked?: boolean[]` 按协议玩家编号 0/1 索引，表示该玩家作为查看者受到限制，并非对应玩家的墓地被锁。受限查看者不能浏览双方墓地；前端按当前实际玩家身份读取该项，不按场地朝向判断，也不据此限制另一个未受影响的查看者。
- 初始状态、`MSG_START(4)` 和 `MSG_RELOAD_FIELD(162)` 均重置为 `[false,false]`；旧快照缺少该字段时按未锁处理，后续提示可正常恢复锁状态。此标记只约束查看入口，不删除、掩码或改写已有公开卡片、墓地内容及展示历史；仍保留 `event:165:<原始负载字节>` 日志，不改变线协议或 API 路由。


### 独立 WindBot 对战
- 机器人房间仅在玩家连接期间保留；玩家 WebSocket 断开后停止机器人并调用 srvpro close_room 清理宿主，不适用真人房间的 30 分钟重连保留。连接接管不触发清理。房间不存在时网页提供返回对战大厅的确认弹窗。
- 机器人目录由固定版本的 `BotWrapper/bot.conf`、Executor Deck 声明与 Dialog 文件生成；`bots` 每项新增 `robot`（机器人名称）。旧 `id` 保持 Deck ID，POST `{name,bot}` 不变；页面按 robot 分组，先选机器人再选卡组。原生进程的 Name、Dialog、Deck 均取服务端目录，不能由请求传入任意参数。
- `GET /public/duel/bots` 返回 `{enabled,bots:[{id,name,description}]}`，仅配置启用的独立 Duel 实例提供机器人。
- `POST /public/duel/bot` 输入 `{name,bot}`，返回现有 standalone join 凭证、房间 URL 和规则。服务端生成随机密码，固定单局、不限时（timeLimit=0）、不限禁限卡表，玩家入房后照常选卡组、准备、开始。
- 玩家成为房主后才启动机器人。机器人通过固定的本机 srvpro 地址及原生协议连接；客户端不能指定可执行文件、Host、Port 或 DeckFile。全局并发上限、创建冷却和进程超时限制由服务端负责；重连不得重复启动机器人。
- `windbot` 根配置：`enabled`（默认 false）、`executable`、`args`、`cwd`、`database`、`max_processes`（默认 4）。路径相对 config.yaml；独立 Duel 启用，Cube 保持关闭。数据库为当前正式卡及 expansion 合并的只读构建产物。
