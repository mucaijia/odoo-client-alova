// utils/alova/adapters/index.ts

import type { AlovaRequestAdapter } from 'alova'

// ---- 平台标识（编译时常量，靠条件编译赋值） ----
let _platform: 'h5' | 'uniapp' = 'uniapp'
// #ifdef H5
_platform = 'h5'
// #endif

// ---- 适配器注册表 ----
const adapterMap: Record<string, () => AlovaRequestAdapter> = {
  h5: () => {
    // 懒加载，避免小程序侧被打包进来
    // #ifdef H5
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { GlobalFetch } = require('@alova/adapter-xhr')
    return GlobalFetch() as unknown as AlovaRequestAdapter
    // #endif
    throw new Error('H5 adapter should not run in non-H5')
  },

  uniapp: () => {
    // #ifndef H5
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { uniappRequestAdapter } = require('@alova/adapter-uniapp')
    return uniappRequestAdapter() as unknown as AlovaRequestAdapter
    // #endif
    throw new Error('uniapp adapter should not run in H5')
  },
}

export function resolveAdapter(): AlovaRequestAdapter {
  return adapterMap[_platform]()
}