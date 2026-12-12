export const tournamentStatus: Record<string, string> = {
  registration: '报名中', drafting: '选牌中', deckbuilding: '构筑中', matches: '对战中', finished: '已结束',
};

export const matchStage: Record<string, string> = {
  round_robin: '单循环', swiss: '瑞士轮', playoff: '淘汰赛', winners: '胜者组', losers: '败者组', grand_final: '总决赛',
};

export const workflowText = {
  moveTo: (zone: string) => `移动到${zone}`, returnTo: (zone: string) => `移回${zone}`, removeFromDeck: '移出构筑',
  zones: { main: '主卡组', extra: '额外卡组', side: '副卡组', pool: '未使用区' },
  missing: (zone: string, n: number) => `${zone}还差 ${n} 张`,
  excess: (zone: string, n: number) => `${zone}超出上限 ${n} 张`,
  wrongZone: '放错区域', nameLimit: '三区合计超过同名上限', quantity: '超过本人实际抓到的份数', unpicked: '本人未抓到此卡',
  showAvailable: '查看可补入的卡', noAvailable: '当前没有可补入主卡组的卡。', add: '加入主卡组',
  checking: '部分卡片资料尚未就绪。', deckReady: '卡组已满足锁定条件', deckCheck: '构筑检查',
  review: '我的轮抽复盘', loading: '正在读取复盘…', emptyReview: '这场比赛没有你的选牌记录。',
  reviewError: '无法读取复盘', retry: '重试', hand: '手次', pack: '牌堆', round: '轮次',
  preflight: '进入对战前检查', returnToBuild: '返回构筑', returnToDraft: '返回选牌', confirmMatches: '确认进入对战',
  disqualified: '整理后将失去参赛资格（DSQ）', autoRepair: '自动整理后可参赛',
  changes: (side: number, pool: number) => `移入副卡组 ${side} 张，退回未使用区 ${pool} 张`,
  updatedPreview: '卡组已更新，请核对最新结果后再次确认。',
  draftDetail: '轮抽明细', selectHistory: '查看范围', byPack: '按牌堆', byPlayer: '按玩家',
  packSize: (pack: number, size: number) => `牌堆 ${pack}（${size} 张）`, originalOrder: '原始牌序', dropped: '弃牌',
  emptyPicks: '这个范围还没有选牌记录。', noHistory: '还没有可查看的牌堆或玩家。',
  timeline: '事件时间线', loadDetail: '正在加载明细…', noEvents: '暂无事件', revertHere: '回溯到此', noSelection: '未选择',
  conflictTitle: '桌号冲突', conflictHelp: '请按对局 ID 核对记录，使用离线桌号修复流程后再录入比分。',
  tableLabel: (round: number, table: number) => `第 ${round} 轮 · 桌 ${table}`, pendingScore: '待录入',
  matchScore: (id: number) => `对局 #${id} 比分`,
  previous: '上一手', next: '下一手', picked: '我的选择', auto: '超时自动选', manual: '手动选',
  options: '当时可选', close: '收起复盘',
};
