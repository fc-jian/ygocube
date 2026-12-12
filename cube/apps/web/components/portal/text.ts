import { tournamentStatus } from '../tournament-workflow-text';

export const portalText = {
  navigation: '主导航', home: '首页', duel: '网页对战', decks: '卡组构筑', games: '休闲游戏',
  guess: '猜卡挑战', draw: '你画我猜', guide: '轮抽指南', admin: '管理控制台', close: '关闭',
  menu: '菜单', quick: '快速入口', tools: '实用工具',
  headline: ['轮抽', '构筑', '对战'],
  intro: '与好友轮流选牌，构筑专属卡组，一决胜负。',
  join: '加入比赛', create: '创建比赛', invitation: '比赛 ID 或邀请链接',
  example: '例如 123 或 /t/123', invalid: '请输入有效的比赛 ID 或本站比赛链接。', next: '前往比赛',
  guideSteps: [
    ['报名并准备', '用比赛 ID 或邀请链接报名，保存玩家令牌。点击准备后，留意开赛提示，在 60 秒内确认。'],
    ['轮流选牌', '从当前牌堆中选牌，再把剩余的牌传给下一位玩家。留意每手倒计时和你的保留时间。'],
    ['构筑卡组', '用选到的牌组建卡组。检查主卡组、额外卡组与副卡组的数量，满足比赛规则后锁定。'],
    ['参加对战', '在对战页查看本轮对手和房间，按比赛指引进入对局。比赛结束后可回顾自己的选牌记录。'],
  ],
  retry: '重新加载', copy: '复制', copied: '已复制', copyFailed: '请手动选择并复制',
  loading: '正在读取比赛…', missing: '找不到这场比赛，请核对比赛 ID。', offline: '暂时无法读取比赛，请稍后重试。',
  status: tournamentStatus,
  full: '已满员', frozen: '已冻结', players: '报名人数', format: '赛制', pool: '卡池', mode: '对局模式',
  formats: { round_robin: '单循环', swiss: '瑞士轮', double_elimination: '双败淘汰' },
  modes: { match: '三局两胜（BO3）', single: '单局（BO1）' },
  register: '报名参加', return: '返回比赛', enter: '进入我的页面', switchPlayer: '使用其他玩家 ID',
  playerId: '玩家 ID', playerHelp: '请使用 1–19 个半角字符，可以含空格，不能含 $。', playerError: '请检查玩家 ID 的长度和字符。',
  displayName: '显示名称（可选）', defaultName: '默认使用玩家 ID', busy: '正在提交…',
  registeredHelp: '输入已报名的玩家 ID，即可返回比赛。', saved: '本机已保存玩家身份', unknown: '没有查到这个玩家 ID，请核对后重试。',
  failed: '报名失败，请稍后重试。', success: '报名成功', token: '玩家令牌',
  tokenHelp: '换设备时需要此令牌。请单独保存，切勿分享给其他人。',
};
