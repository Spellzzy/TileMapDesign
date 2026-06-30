import { createApp } from 'vue';
import App from './App.vue';
import './styles/global.css';
import { bootstrapPersistence } from '@/editor/persistence';

// 先恢复本地工程，再挂载（避免出现一闪的空白默认地图）
bootstrapPersistence();

createApp(App).mount('#app');
