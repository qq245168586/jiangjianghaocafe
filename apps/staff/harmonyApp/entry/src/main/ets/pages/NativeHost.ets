import { common, Want, wantAgent } from '@kit.AbilityKit'
import { notificationManager } from '@kit.NotificationKit'
import { fileIo as fs, picker } from '@kit.CoreFileKit'
import host from 'libentry.so'
import { clearSession, hash, readSession, saveSession } from './SecureStorage'

// Keep ordinals aligned with ArkHost.kt. No credentials or customer details enter notification intents.
enum Operation { Request = 1, Refresh, Show, Clear, Choose, Export, Digest, ReadSession, SaveSession, ClearSession }
enum Event { Granted = 1, Denied, Unknown, Unavailable, Tap, Photo, Canceled, Saved, Failed, Resume }
const MaxImageBytes = 2 * 1024 * 1024
const AllowedSuffixes = '.png,.jpg,.jpeg'
const Empty = new ArrayBuffer(0)
let asked = false
let generation = 0

function signal(event: Event, data: ArrayBuffer = Empty): void {
  host.hostEvent(event, data)
}

export function handleNotice(want: Want): void {
  const message = want.parameters?.staffMessageId
  if (typeof message === 'string' && /^[0-9a-f]{32}$/.test(message)) {
    const data = new ArrayBuffer(message.length)
    const bytes = new Uint8Array(data)
    for (let index = 0; index < message.length; index++) bytes[index] = message.charCodeAt(index)
    signal(Event.Tap, data)
  }
}

export function resumeNativeHost(): void {
  signal(Event.Resume)
}

function permission(): void {
  try {
    const granted = notificationManager.isNotificationEnabledSync()
    signal(granted ? Event.Granted : (asked ? Event.Denied : Event.Unknown))
  } catch {
    signal(Event.Unavailable)
  }
}

async function ask(context: common.UIAbilityContext): Promise<void> {
  try {
    if (notificationManager.isNotificationEnabledSync()) return
    // HarmonyOS only presents its authorization prompt once. A later explicit tap opens settings.
    if (asked && canIUse('SystemCapability.Notification.NotificationSettings')) {
      await notificationManager.openNotificationSettings(context)
    } else {
      asked = true
      await notificationManager.requestEnableNotification(context)
    }
  } catch {
    // Canceled or disabled. Resolve the actual permission before returning to the inbox.
  } finally {
    permission()
  }
}

async function clear(): Promise<void> {
  generation++
  try {
    await notificationManager.cancelAll()
  } catch {
    // Notification service may be unavailable. Local logout must still finish.
  }
}

async function notify(context: common.UIAbilityContext, key: string, title: string, body: string): Promise<void> {
  const session = generation
  const id = Number.parseInt(key.substring(0, 7), 16)
  const target: Want = {
    abilityName: context.abilityInfo.name,
    bundleName: context.abilityInfo.bundleName,
    parameters: { staffMessageId: key }
  }
  const info: wantAgent.WantAgentInfo = {
    wants: [target],
    actionType: wantAgent.OperationType.START_ABILITY,
    actionFlags: [wantAgent.WantAgentFlags.CONSTANT_FLAG],
    requestCode: id
  }
  const tap = await wantAgent.getWantAgent(info)
  if (session !== generation) return
  const request: notificationManager.NotificationRequest = {
    id: id,
    label: key,
    wantAgent: tap,
    notificationSlotType: notificationManager.SlotType.SERVICE_INFORMATION,
    content: {
      notificationContentType: notificationManager.ContentType.NOTIFICATION_CONTENT_BASIC_TEXT,
      normal: { title: title, text: body }
    }
  }
  await notificationManager.publish(request)
  if (session !== generation) await notificationManager.cancel(id, key)
}

async function choose(context: common.UIAbilityContext): Promise<void> {
  const options = new picker.DocumentSelectOptions()
  options.fileSuffixFilters = [AllowedSuffixes]
  options.maxSelectNumber = 1
  const paths = await new picker.DocumentViewPicker(context).select(options)
  if (!paths.length) {
    signal(Event.Canceled)
    return
  }
  const file = await fs.open(paths[0], fs.OpenMode.READ_ONLY)
  let result: ArrayBuffer = Empty
  try {
    const size = (await fs.stat(file.fd)).size
    if (size > 0 && size <= MaxImageBytes) {
      const bytes = new ArrayBuffer(size)
      if (await fs.read(file.fd, bytes) === size) result = bytes
    }
  } finally {
    await fs.close(file)
  }
  signal(Event.Photo, result)
}

async function save(context: common.UIAbilityContext, name: string, data: ArrayBuffer): Promise<void> {
  const options = new picker.DocumentSaveOptions()
  options.newFileNames = [name]
  const paths = await new picker.DocumentViewPicker(context).save(options)
  if (!paths.length) {
    signal(Event.Failed)
    return
  }
  const file = await fs.open(paths[0], fs.OpenMode.WRITE_ONLY | fs.OpenMode.TRUNC)
  let complete = false
  try {
    complete = await fs.write(file.fd, data) === data.byteLength
  } finally {
    await fs.close(file)
  }
  signal(complete ? Event.Saved : Event.Failed)
}

export function installNativeHost(context: common.UIAbilityContext): void {
  host.installHost((action: number, key: string, title: string, body: string, bytes: ArrayBuffer): ArrayBuffer => {
    switch (action) {
      case Operation.Request:
        ask(context)
        break
      case Operation.Refresh:
        permission()
        break
      case Operation.Show:
        notify(context, key, title, body).catch(() => permission())
        break
      case Operation.Clear:
        clear()
        break
      case Operation.Choose:
        choose(context).catch(() => signal(Event.Canceled))
        break
      case Operation.Export:
        save(context, key, bytes).catch(() => signal(Event.Failed))
        break
      case Operation.Digest:
        return hash(new Uint8Array(bytes)).slice().buffer
      case Operation.ReadSession:
        return readSession(key)
      case Operation.SaveSession:
        saveSession(key, bytes)
        break
      case Operation.ClearSession:
        clearSession(key)
        break
    }
    return Empty
  })
}
