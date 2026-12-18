import { ArkUIViewController, Compose } from '@cpf-kmp-cmp/compose'
import host from 'libentry.so'
import { common } from '@kit.AbilityKit'
import { installNativeHost, resumeNativeHost } from './NativeHost'
import { sealLogin } from './LoginCipher'

@Entry
@Component
struct Index {
  private screen?: ArkUIViewController

  aboutToAppear(): void {
    host.installLoginSealer(sealLogin)
    const context = this.getUIContext().getHostContext() as common.UIAbilityContext
    installNativeHost(context)
    this.screen = host.createScreen()
  }

  onPageShow(): void { this.screen?.onPageShow(); resumeNativeHost() }
  onPageHide(): void { this.screen?.onPageHide() }
  onBackPress(): boolean { return this.screen?.onBackPress() ?? false }

  build() {
    Column() {
      if (this.screen) {
        Compose({ controller: this.screen, libraryName: 'entry', onBackPressed: () => false })
      } else {
        Text($r('app.string.load_error'))
      }
    }.width('100%').height('100%')
  }
}
