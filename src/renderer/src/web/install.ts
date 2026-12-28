import { createWebBridge } from './bridge'
import './web.css'
// Native Electron's preload is present before this module executes. Do not
// overwrite it. Browser builds expose exactly the same narrow API contract.
if (!window.teachboard) window.teachboard = createWebBridge()
