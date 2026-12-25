import { createApp } from 'vue'
import App from './App.vue'
import './style.css'
import platform, { registerPlatform, selectPlatform } from './platform/index.js'
import * as webPlatform from './platform/web.js'

// 浏览器入口: 注册并选中 web 平台实现
// (小游戏入口见 src/main.minigame.js, 不引用 Vue, 不依赖 document/window)
registerPlatform('web', webPlatform)
selectPlatform('web')

createApp(App).mount('#app')
