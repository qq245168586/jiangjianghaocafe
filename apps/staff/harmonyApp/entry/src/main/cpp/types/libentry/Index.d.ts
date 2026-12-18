import type { ArkUIViewController } from '@cpf-kmp-cmp/compose/src/main/cpp/types/libcompose_arkui_utils'
export const createScreen: () => ArkUIViewController
export const installLoginSealer: (handler: (spki: ArrayBuffer, aad: ArrayBuffer, input: ArrayBuffer) => ArrayBuffer[]) => void
export const installHost: (handler: (operation: number, key: string, title: string, body: string, bytes: ArrayBuffer) => ArrayBuffer) => void
export const hostEvent: (event: number, bytes: ArrayBuffer) => void
