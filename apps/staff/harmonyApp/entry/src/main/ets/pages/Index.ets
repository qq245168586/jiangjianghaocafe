import { ArkUIViewController, Compose } from '@cpf-kmp-cmp/compose'
import host from 'libentry.so'

@Entry
@Component
struct Index {
  private screen?: ArkUIViewController

  aboutToAppear(): void {
    this.screen = host.createScreen()
  }

  onPageShow(): void { this.screen?.onPageShow() }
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
