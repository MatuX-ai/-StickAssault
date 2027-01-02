// 游戏常量配置
export const GAME_WIDTH = 512 // 逻辑分辨率宽 (16:9 内部画布)
export const GAME_HEIGHT = 288 // 逻辑分辨率高 (与经典 NES 比例接近, 放大显示)
export const TILE = 16 // 瓦片大小
export const GRAVITY = 0.5
export const MAX_FALL = 9

// 玩家
export const PLAYER_SPEED = 2.1 // 平地/空中同速, 32 帧滞空跳距约 67px (4.2 格), 跨 3 格沟留 1 格余量
export const JUMP_POWER = 8.2 // 60Hz 下平地滞空 32 帧 (约 0.53s)
export const AIR_SPEED_MULT = 1.0 // 空中水平速度倍率 (与地面相同, 保持原版手感)
// 空翻: 跳跃时身体绕中心旋转的角速度 (弧度/帧)
// 目标是**一次跳跃正好转满 360°**: 滞空 32 帧, 首个离地帧开始转,
// 因此每帧 2π/31 ≈ 0.2027 rad, 32 帧落地时恰好转过一整圈。
export const FLIP_SPEED = Math.PI * 2 / 31
export const PLAYER_W = 14
export const PLAYER_H = 22
export const PLAYER_H_CROUCH = 14
export const PLAYER_H_PRONE = 10 // 卧倒 (匍匐) 碰撞盒高度
export const PRONE_HOLD_FRAMES = 18 // 按住 ↓ 多少帧后由下蹲切换为卧倒 (约 0.3 秒)
export const INVULN_FRAMES = 110 // 开局 / 复活无敌帧 (约 1.83 秒)
// 生命值 (与命数分离): 每条命 5 格血, 血空才扣 1 条命
export const PLAYER_MAX_HP = 5
// 受击后的短暂无敌帧 (约 0.27 秒)
//
// **为什么从 45 帧 (0.75 秒) 缩短到 16 帧:**
// 旧实现让**所有**伤害源共享同一段无敌期, 高密度火力下大量命中被静默吞掉
// (实测每帧一发持续扫射 3 秒: 90 次命中只扣 5 次血, 其余 85 次被吞),
// 玩家会看到"子弹穿过身体但血不掉" —— 这是实机反馈过的真实问题。
// 缩短后仍能防止"同一瞬间多个碰撞源叠加清空血条", 但持续火力能持续扣血。
export const HIT_INVULN_FRAMES = 16
// 弹药箱耐久: 打满后整箱爆碎消失 (瓦片清空, 不再挡路)
export const CRATE_MAX_HP = 3
export const DROP_THROUGH_FRAMES = 12 // ↓+跳 下穿薄平台时的穿透窗口
// 游泳 (水下关卡)
export const SWIM_SPEED = 1.2
export const SWIM_BUOYANCY = -0.15 // 轻微上浮力
export const SWIM_FRICTION = 0.92 // 水阻力衰减
export const SWIM_UP_POWER = 2.0 // 按上浮键的推进力

// 子弹
export const BULLET_SPEED = 6
export const PLAYER_FIRE_INTERVAL = 12 // 帧
export const ENEMY_FIRE_INTERVAL = 90

// === 手雷 (玩家投掷炸弹) ===
// 出厂配 5 颗: 可炸掉地雷 (排雷开路) / 炸伤敌人 / 炸毁弹药箱 (清障)
//
// 手感基准 (按 60fps): 引信 42 帧 (0.7 秒) + 水平初速 4.0px/帧
//   -> 空中飞行约 84px, 落地后靠摩擦再滑 30-50px, 最终落点距投掷点 ~120px。
//   爆炸半径 72px (约 4.5 格) 覆盖落点周边一大片, 视觉爆炸半径与判定范围一致。
export const PLAYER_GRENADES = 5      // 每条命携带的手雷上限
export const GRENADE_FUSE = 42        // 引信帧数 (约 0.7 秒)
export const GRENADE_SPEED = 4.0      // 投掷初速 (逻辑 px/帧)
export const GRENADE_LIFT = 2.2       // 抛掷上抛量 (形成抛物线)
export const GRENADE_GRAVITY = 0.30   // 手雷重力
export const GRENADE_RADIUS = 72      // 爆炸半径 (px, 约 4.5 格; 视觉爆炸同样按此半径展开)
export const GRENADE_DAMAGE = 2       // 爆炸对单个敌人造成的伤害
export const GRENADE_ROLL_FRICTION = 0.62 // 贴地滚动摩擦 (越小停得越快)

// 颜色 (8-bit 经典调色板)
export const COLORS = {
  sky: '#5c94fc',
  ground: '#7c4a1a',
  groundDark: '#5c2c0a',
  grass: '#3ca028',
  grassDark: '#246018',
  rock: '#888888',
  rockDark: '#555555',
  water: '#3c6cc8',
  // 玩家配色 (实心剪影火柴人: 亮红主角 / 黑色敌人)
  player: '#fc2848',       // 主角实心色 (高对比亮红)
  playerSkin: '#fce8d8',   // 白皙肤色
  playerHat: '#1a1a2a',    // 黑色长发
  playerHair: '#1a1a2a',   // 黑发
  playerAccent: '#fcd8e8', // 粉色装饰
  playerDetail: '#fcb068', // 金色蛇饰
  // 2P 实心色 (蓝色)
  playerBlue: '#2860c8',
  enemy: '#c82828',
  enemySkin: '#fcbcb0',
  bullet: '#f8f8f8',
  explosion: '#fc8c28',
  text: '#fcfcfc',
  shadow: '#181818',
  // 沙漠主题颜色
  desertSky: '#f8c868',
  desertSkyDark: '#e8a848',
  sand: '#e8b858',
  sandDark: '#c88838',
  sandLight: '#f8d878',
  dune: '#d89838',
  cactus: '#3c7818',
  cactusDark: '#244c10',
  // 弹药箱 (沙漠关障碍, 占 2 格高 32px, 可跳上顶)
  ammoCrate: '#8a6a3c',
  ammoCrateTop: '#a8834a',
  ammoCrateDark: '#4a3620',
  oilTank: '#686868',
  oilTankDark: '#383838',
  metalPlatform: '#888888',
  metalPlatformDark: '#484848',
  mechBody: '#787878',
  mechBodyDark: '#484848',
  mechCockpit: '#2868d8',
  mechJoint: '#282828',
  mechWeapon: '#882828',
  // 水下主题颜色
  underwaterSky: '#0a2868',
  underwaterSkyLight: '#1858a8',
  waterDeep: '#0a2058',
  waterShallow: '#1858a8',
  waterSurface: '#3888d8',
  waterOverlay: 'rgba(20, 80, 180, 0.35)',
  coral: '#5a8f88',       // 去粉感: 原 #fc6488 亮粉 -> 哑光海青石色
  coralDark: '#33605a',   // 原 #a83868
  coralBranch: '#88b8ae', // 原 #fc8ca8
  rustMetal: '#8c5828',
  rustMetalDark: '#5c3818',
  rustMetalLight: '#bc7838',
  seaweed: '#2c7c3c',
  seaweedDark: '#1c4c28',
  stoneColumn: '#6e7c84',     // 去紫感: 原 #787898
  stoneColumnDark: '#424e56', // 原 #484868
  mineBody: '#383838',
  mineSpike: '#888888',
  mineLight: '#fc2828',
  jellyfish: '#f8c878',       // 去粉感: 原 #f8a8e8 -> 暖琥珀, 深蓝水下对比度仍高
  jellyfishDark: '#b88438',   // 原 #c868b8
  torpedo: '#484858',
  torpedoDark: '#282838',
  torpedoTip: '#fc2828',
  octopus: '#b06a48',        // 去紫感: 原 #a83878 -> 锈褐色, 与海藻绿区分
  octopusDark: '#6c3e28',    // 原 #682848
  inkColor: '#383848',
  deepMechBody: '#385878',
  deepMechBodyDark: '#283848',
  deepMechLight: '#48a8c8',
  bubble: 'rgba(180, 220, 255, 0.5)'
}

// 武器类型 (对齐 FC/NES 原版: N 普通 / M 机枪 / L 激光 / F 火焰 / S 散弹)
// maxBullets 为同屏弹数上限 (N=4, M=6, L=8 (多段光束在途), F=28 (7 道火焰 × 4 轮), S=10);
// gun 为原版 GUN 变量编号, 供 Boss HP 公式使用。
export const WEAPONS = {
  N: { name: 'NORMAL', interval: 12, speed: 6, color: '#fcfcfc', count: 1, maxBullets: 4, gun: 0 },
  M: { name: 'MACHINE', interval: 8, speed: 6, color: '#fcfcfc', count: 1, maxBullets: 6, gun: 1 },
  L: { name: 'LASER', interval: 10, speed: 10, color: '#28e8fc', count: 1, maxBullets: 8, beam: true, length: 64, gun: 2 },
  // F = 超级散弹火焰: 向前方扇形喷出 7 道远距离火焰流 (穿透敌人、可穿土壤), 不再只是近身短焰
  F: { name: 'FIRE', interval: 14, speed: 5.6, color: '#fc4c28', count: 7, spread: 0.18, maxBullets: 28, flame: true, life: 190, gun: 3 },
  S: { name: 'SPREAD', interval: 16, speed: 5.5, color: '#fc8c28', spread: 0.28, count: 3, maxBullets: 10, gun: 4 }
}
// 拾取武器直接替换当前武器, 死亡回到 N; 无手动循环切枪。
export const DEFAULT_WEAPON = 'N'
export const FALCON_LETTER = 'X' // 极稀有 Falcon 清屏道具 (不是可装备武器)
export const FALCON_MECH_DAMAGE = 1 // Falcon 对载具/机械/Boss 仅造成 1 点低伤害

// 原版 1UP 得分阶梯 (共 7 级, 非每 20000 分固定奖命), 无命数封顶
export const EXTRA_LIFE_THRESHOLDS = [20000, 40000, 80000, 120000, 150000, 170000, 200000]
// 通关奖命: 每打过 N 关送 1 条命 (第 3、6 关通关时触发)
export const LEVEL_CLEAR_LIFE_INTERVAL = 3
// 击杀奖命: 累计击杀每满 100 个敌人送 1 条命 (跨关累计, 重试本关回退)
export const KILLS_PER_EXTRA_LIFE = 100
// 击杀连击 Combo (仅计连续击杀, 不改 1UP 阈值; 60fps 逻辑帧计时)
export const COMBO_TIMEOUT_FRAMES = 210 // 3.5 秒无新击杀则清零
export const COMBO_MULT_STEP = 0.1 // 每多 1 连击 +0.1 倍
export const COMBO_MULT_MAX = 2 // 得分倍率上限 x2
export const COMBO_FLASH_FRAMES = 12 // 连击升级高亮/闪烁帧数
// 续关次数 (街机版明确最多 3 次; FC 具体次数待核实, 此处取 3 次实现)
export const CONTINUES_MAX = 3

// 原版 Boss HP 公式参数 (FINISHED=周目数, GUN=当前武器编号)
export function bossHpStage8Main(finished, gun) { return 55 + 16 * finished + 16 * gun }
export function bossHpStage8Mouth(finished, gun) { return 4 + 2 * finished + gun }
export function bossHpStage8Pods(finished, gun) { return 24 + 2 * finished + 2 * gun }
export function bossHpStage6(gun) { return 45 + 6 * gun } // 由 64+8*gun 下调, 平顺 4-8 关 Boss 难度曲线
