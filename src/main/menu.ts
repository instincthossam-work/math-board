import { Menu, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import { COMMAND_MAP } from '../shared/commands'
import { translate } from '../shared/i18n'
import { APP, IPC, type MenuState, type RecentFile } from '../shared/ipc'

/**
 * Builds the native application menu. Keyboard shortcuts are handled in the
 * renderer (so they respect text-editing focus and user customisation); the
 * menu only *displays* them, hence `registerAccelerator: false`.
 */
export function buildMenu(
  win: BrowserWindow | null,
  state: MenuState,
  recent: RecentFile[],
  isDev: boolean
): Menu {
  const isMac = process.platform === 'darwin'
  const lang = state.language ?? 'en'
  const m = (key: string, params?: Record<string, string | number>) => translate(lang, key, params)
  const send = (command: string, arg?: string) => win?.webContents.send(IPC.menuCommand, command, arg)

  const item = (id: string, extra: Partial<MenuItemConstructorOptions> = {}): MenuItemConstructorOptions => ({
    id,
    label: (() => {
      const translated = m(`command.${id}`)
      return translated === `command.${id}` ? (COMMAND_MAP[id]?.label ?? id) : translated
    })(),
    accelerator: state.accelerators[id],
    registerAccelerator: false,
    click: () => send(id),
    ...extra
  })
  const sep: MenuItemConstructorOptions = { type: 'separator' }

  const recentItems: MenuItemConstructorOptions[] = recent.length
    ? [
        ...recent.map((r) => ({ label: r.name, sublabel: r.path, click: () => send('file.openRecent', r.path) })),
        sep,
        { label: m('menu.clearRecent'), click: () => send('file.clearRecent') }
      ]
    : [{ label: m('menu.noRecentLessons'), enabled: false }]

  const template: MenuItemConstructorOptions[] = []

  if (isMac) {
    template.push({
      label: APP.appName,
      submenu: [
        item('help.about', { label: m('menu.aboutApp', { app: APP.appName }) }),
        sep,
        item('app.settings', { label: m('menu.settings') }),
        sep,
        { role: 'services' },
        sep,
        { role: 'hide', label: m('menu.hideApp', { app: APP.appName }) },
        { role: 'hideOthers' },
        { role: 'unhide' },
        sep,
        { role: 'quit', label: m('menu.quitApp', { app: APP.appName }) }
      ]
    })
  }

  template.push({
    label: m('menu.file'),
    submenu: [
      item('file.new'),
      item('file.open'),
      { label: m('menu.openRecent'), submenu: recentItems },
      sep,
      item('file.save'),
      item('file.saveAs'),
      sep,
      item('file.importPdf'),
      item('insert.image'),
      sep,
      {
        label: m('menu.export'),
        submenu: [item('file.exportPdf'), item('file.exportPng'), item('file.exportJpeg'), item('file.exportAllPng')]
      },
      item('file.print'),
      sep,
      isMac ? { role: 'close', label: m('menu.closeWindow') } : { label: m('menu.exit'), click: () => win?.close() }
    ]
  })

  template.push({
    label: m('menu.edit'),
    submenu: [
      item('edit.undo', { enabled: state.canUndo }),
      item('edit.redo', { enabled: state.canRedo }),
      sep,
      item('edit.cut', { enabled: state.hasSelection }),
      item('edit.copy', { enabled: state.hasSelection }),
      item('edit.paste'),
      item('edit.duplicate', { enabled: state.hasSelection }),
      item('edit.delete', { enabled: state.hasSelection }),
      sep,
      item('edit.selectAll'),
      sep,
      {
        label: m('menu.arrange'),
        submenu: [
          item('edit.bringToFront', { enabled: state.hasSelection }),
          item('edit.bringForward', { enabled: state.hasSelection }),
          item('edit.sendBackward', { enabled: state.hasSelection }),
          item('edit.sendToBack', { enabled: state.hasSelection })
        ]
      },
      item('edit.saveToLibrary', { enabled: state.hasSelection }),
      ...(isMac ? [] : [sep, item('app.settings')])
    ]
  })

  template.push({
    label: m('menu.view'),
    submenu: [
      item('view.zoomIn'),
      item('view.zoomOut'),
      item('view.zoomFit'),
      item('view.zoom100'),
      sep,
      item('view.togglePages'),
      item('view.resources'),
      sep,
      item('view.presentFromStart'),
      item('view.present'),
      item('view.toggleFullScreen'),
      ...(isDev ? [sep, { role: 'toggleDevTools' } as MenuItemConstructorOptions] : [])
    ]
  })

  template.push({
    label: m('menu.insert'),
    submenu: [
      item('tool.text', { label: m('menu.text') }),
      item('insert.math'),
      item('insert.table'),
      item('insert.image'),
      sep,
      item('tool.shape', { label: m('menu.shape') }),
      item('tool.line', { label: m('menu.lineOrArrow') }),
      item('tool.polygon', { label: m('menu.polygon') })
    ]
  })

  template.push({
    label: m('menu.page'),
    submenu: [
      item('page.new'),
      item('page.duplicate'),
      item('page.delete'),
      sep,
      item('page.prev'),
      item('page.next'),
      item('page.first'),
      item('page.last'),
      sep,
      item('section.new'),
      sep,
      item('page.background'),
      item('page.setup'),
      item('page.clear')
    ]
  })

  template.push({
    label: m('menu.teaching'),
    submenu: [
      item('teach.timer'),
      item('teach.calculator'),
      item('teach.graph'),
      item('teach.picker'),
      sep,
      item('teach.ruler'),
      item('teach.protractor'),
      item('teach.setsquare'),
      item('tool.compass'),
      sep,
      item('teach.magnifier'),
      item('teach.spotlight'),
      item('teach.shade'),
      sep,
      item('view.resources')
    ]
  })

  template.push({
    label: m('menu.help'),
    role: 'help',
    submenu: [item('help.shortcuts'), ...(isMac ? [] : [sep, item('help.about', { label: m('menu.aboutApp', { app: APP.appName }) })])]
  })

  if (isMac) {
    template.splice(template.length - 1, 0, { role: 'windowMenu' })
  }

  return Menu.buildFromTemplate(template)
}

