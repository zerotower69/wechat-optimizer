import { createApp } from 'vue'
import App from './App'
import { createAppRouter } from './router'
import { initializeTheme } from './state/theme'
import './styles.css'
import './tailwind.css'

initializeTheme()
const app = createApp(App)
app.use(createAppRouter())
app.mount('#app')
