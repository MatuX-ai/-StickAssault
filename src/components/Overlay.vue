<template>
  <div class="overlay">
    <div class="panel" :class="type">
      <h1 v-if="type === 'start'" class="title red">STICK ASSAULT</h1>
      <h1 v-else-if="type === 'gameover'" class="title red">MISSION FAILED</h1>
      <h1 v-else-if="type === 'victory'" class="title cyan">MISSION COMPLETE</h1>

      <p v-if="type === 'start'" class="subtitle start-sub">REDLINE SQUAD</p>
      <p v-if="type === 'start'" class="cn-title">—— 火柴突击 ——</p>
      <p v-if="type === 'gameover'" class="subtitle">任务失败</p>
      <p v-if="type === 'victory'" class="subtitle">任务完成</p>

      <div v-if="type !== 'start'" class="final-score">
        FINAL SCORE: <span>{{ String(score).padStart(6, '0') }}</span>
      </div>

      <button class="start-btn" @click="$emit('start')">
        {{ type === 'start' ? 'START MISSION' : (type === 'victory' ? '再玩一次' : '重新开始') }}
      </button>

      <div v-if="type === 'start'" class="instructions">
        <div class="ins-title">操作说明</div>
        <div class="ins-row"><span class="key">← →</span> / <span class="key">A D</span> 移动</div>
        <div class="ins-row"><span class="key">↑</span> 向上瞄准 / <span class="key">↓</span> 蹲下</div>
        <div class="ins-row"><span class="key">Z</span> / <span class="key">空格</span> 跳跃</div>
        <div class="ins-row"><span class="key">X</span> 射击</div>
        <div class="ins-row"><span class="key">C</span> 换武器</div>
        <div class="ins-row"><span class="key">Enter</span> 暂停</div>
        <div class="ins-row mobile-ins">手机: 建议横屏 / 竖屏自动旋转</div>
        <div class="ins-row tip">武器: S散弹 L激光 F喷火 B闪光弹(清屏)</div>
      </div>
    </div>
  </div>
</template>

<script setup>
defineProps({
  type: { type: String, default: 'start' }, // start | gameover | victory
  score: { type: Number, default: 0 }
})
defineEmits(['start'])
</script>

<style scoped>
.overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(8, 10, 18, 0.78);
  z-index: 20;
  padding: 20px;
}

.panel {
  text-align: center;
  font-family: 'Courier New', monospace;
  max-width: 460px;
  padding: 20px 40px;
  background: rgba(14, 18, 30, 0.92);
  border: 1px solid rgba(168, 176, 200, 0.45);
  box-shadow: 0 0 40px rgba(0, 0, 0, 0.5), inset 0 0 20px rgba(0, 0, 0, 0.3);
}

.title {
  font-size: 48px;
  font-weight: bold;
  letter-spacing: 4px;
  text-shadow: 3px 3px 0 #000, 6px 6px 0 rgba(0,0,0,0.4), 0 0 20px rgba(252,40,72,0.4);
  margin-bottom: 8px;
}

.title.red { color: #fc2848; }
.title.cyan { color: #28e8fc; }

.subtitle {
  font-size: 20px;
  color: #28e8fc;
  letter-spacing: 6px;
  margin-bottom: 24px;
  text-shadow: 2px 2px 0 #000, 0 0 12px rgba(40,232,252,0.3);
}
.subtitle.start-sub {
  margin-bottom: 8px;
}
.cn-title {
  color: #fcfcfc;
  font-size: 16px;
  letter-spacing: 3px;
  margin-bottom: 24px;
  text-shadow: 2px 2px 0 #000;
}

.final-score {
  color: #fcfcfc;
  font-size: 16px;
  margin-bottom: 24px;
  text-shadow: 1px 1px 0 #000;
}
.final-score span {
  color: #fcfcfc;
  font-weight: bold;
  font-size: 20px;
}

.start-btn {
  background: rgba(10, 14, 24, 0.95);
  color: #fcfcfc;
  border: 2px solid #fc2848;
  padding: 12px 36px;
  font-size: 16px;
  font-weight: bold;
  letter-spacing: 2px;
  border-radius: 0;
  box-shadow: none;
  transition: transform 0.05s;
  cursor: pointer;
}
.start-btn:active {
  transform: translateY(2px);
}
.start-btn:hover {
  border-color: #fcfcfc;
}

.instructions {
  margin-top: 28px;
  text-align: left;
  display: inline-block;
  color: #a8b0c8;
  font-size: 13px;
  line-height: 1.9;
}
.ins-title {
  color: #28e8fc;
  font-weight: bold;
  margin-bottom: 6px;
  text-align: center;
  letter-spacing: 2px;
}
.key {
  display: inline-block;
  background: rgba(40, 232, 252, 0.12);
  border: 1px solid rgba(40, 232, 252, 0.4);
  border-radius: 3px;
  padding: 0 6px;
  margin: 0 2px;
  color: #28e8fc;
}
.tip {
  color: #28e8fc;
  margin-top: 8px;
  font-size: 12px;
}
.mobile-ins { color: #fc2848; }
</style>
