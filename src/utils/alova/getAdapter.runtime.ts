// utils/alova/getAdapter.runtime.ts

/**
 * 判断是否在 H5（浏览器）环境
 * - uni-app H5 编译后：有 window 且有 document
 * - 小程序：没有 window
 * - App：没有 window（或 uni 有但 window 没有 fetch）
 */
function isH5(): boolean {
  // 最可靠的判断：uni-app 会在 H5 下挂 __UNI__ 或在编译时注入
  // 但运行时最稳的是：
  return typeof window !== 'undefined' && typeof document !== 'undefined'
}

export function getAdapter() {
  if (isH5()) {
    // H5：走 fetch（alova 内置 GlobalFetch）
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { GlobalFetch } = require('@alova/adapter-xhr') as typeof import('@alova/adapter-xhr')
    return GlobalFetch()
  } else {
    // 小程序 / App：走 uni.request
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { uniappRequestAdapter } = require('@alova/adapter-uniapp') as typeof import('@alova/adapter-uniapp')
    return uniappRequestAdapter()
  }
}