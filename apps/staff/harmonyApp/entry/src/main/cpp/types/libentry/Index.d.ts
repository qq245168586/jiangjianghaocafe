import type { ArkUIViewController } from '@cpf-kmp-cmp/compose/src/main/cpp/types/libcompose_arkui_utils'
export const createScreen: () => ArkUIViewController
export const installLoginSealer: (handler: (spki: ArrayBuffer, aad: ArrayBuffer, input: ArrayBuffer) => ArrayBuffer[]) => void
