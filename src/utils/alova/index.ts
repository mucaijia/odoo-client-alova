// utils/alova/index.ts
import { createAlova } from 'alova'
import { resolveAdapter } from './adapters'

export const alova = createAlova({
  baseURL: import.meta.env.VITE_API_BASE_URL || '',
  timeout: 8000,
  requestAdapter: resolveAdapter(),

  beforeRequest(method) {
    const token = uni.getStorageSync('token')
    if (token) {
      method.config.headers = {
        ...method.config.headers,
        Authorization: `Bearer ${token}`,
      }
    }
  },

  responded: async (response) => {
    // H5 下 response 是 Response；小程序下是 uni 的下载对象
    // 如果你统一类型麻烦，用条件编译分别处理：
    // #ifdef H5
    const resp = response as Response
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    return resp.json()
    // #endif

    // #ifndef H5
    // uni.request 的成功回调里 response 已经是 { statusCode, data }
    // 但 alova 的 adapter-uniapp 已帮你规范化过了
    return response as any
    // #endif
  }
})