import { UIAbility, Want } from '@kit.AbilityKit';
import { handleNotice } from '../pages/NativeHost';
import { window } from '@kit.ArkUI';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { CANVAS, INK, PANEL } from './Brand';

export default class EntryAbility extends UIAbility {
  onCreate(want: Want): void { handleNotice(want); }

  onNewWant(want: Want): void { handleNotice(want); }

  async onWindowStageCreate(stage: window.WindowStage): Promise<void> {
    try {
      const mainWindow = stage.getMainWindowSync();
      await mainWindow.setWindowLayoutFullScreen(false);
      await mainWindow.setWindowSystemBarProperties({
        statusBarColor: CANVAS, statusBarContentColor: INK,
        navigationBarColor: PANEL, navigationBarContentColor: INK
      });
    } catch {
      hilog.warn(0x0000, 'StaffHost', 'Using default window insets');
    }
    try {
      await stage.loadContent('pages/Index');
    } catch {
      hilog.error(0x0000, 'StaffHost', 'Entry page failed to load');
    }
  }
}
