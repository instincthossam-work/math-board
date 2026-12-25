import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { COMMANDS } from '../../src/shared/commands'
import { PAGE_SIZE_PRESETS, PATTERN_KINDS } from '../../src/renderer/src/core/model'
import { dirFor, translate } from '../../src/renderer/src/i18n'
import { defaultSettings, sanitizeSettings } from '../../src/renderer/src/state/settings'
import ar from '../../src/shared/locales/ar.json'
import en from '../../src/shared/locales/en.json'

describe('i18n dictionaries', () => {
  it('ar and en have identical key sets', () => {
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort())
  })

  it('no empty translations', () => {
    for (const dict of [en, ar]) {
      for (const [key, value] of Object.entries(dict)) expect(value.trim(), key).not.toBe('')
    }
  })

  it('every command in the catalogue has a label in both locales', () => {
    for (const cmd of COMMANDS) {
      expect(en).toHaveProperty(`command.${cmd.id}`)
      expect(ar).toHaveProperty(`command.${cmd.id}`)
    }
  })

  it('english command labels match the shared catalogue exactly', () => {
    for (const cmd of COMMANDS) {
      expect((en as Record<string, string>)[`command.${cmd.id}`]).toBe(cmd.label)
    }
  })
})

describe('translate', () => {
  it('returns the Arabic string for ar', () => {
    expect(translate('ar', 'command.edit.undo')).toBe('تراجع')
    expect(translate('en', 'command.edit.undo')).toBe('Undo')
  })

  it('falls back to the key for unknown keys', () => {
    expect(translate('ar', 'no.such.key')).toBe('no.such.key')
  })

  it('interpolates named params and leaves unknown ones intact', () => {
    expect(translate('en', 'chrome.zoomValue', { percent: 150 })).toBe('Zoom 150%. Click for 100%.')
    expect(translate('en', 'chrome.zoomValue')).toContain('{percent}')
  })

  it('maps locales to text direction', () => {
    expect(dirFor('ar')).toBe('rtl')
    expect(dirFor('en')).toBe('ltr')
  })
})

describe('language setting', () => {
  it('defaults to English and sanitizes invalid values', () => {
    expect(defaultSettings().language).toBe('en')
    expect(sanitizeSettings({ language: 'ar' }).language).toBe('ar')
    expect(sanitizeSettings({ language: 'fr' }).language).toBe('en')
    expect(sanitizeSettings(null).language).toBe('en')
  })
})

describe('slice 2 dictionaries (PropertyBar, Dialogs, Settings)', () => {
  const slice2 = Object.keys(en).filter((k) => /^(common|prop|dialog|preset|pattern)\./.test(k) || (k.startsWith('settings.') && !k.startsWith('settings.tab.') && !k.startsWith('settings.language.')))

  it('covers the new namespaces with real Arabic, not copies of English', () => {
    expect(slice2.length).toBeGreaterThanOrEqual(200)
    for (const key of slice2) {
      const arValue = (ar as Record<string, string>)[key]
      expect(arValue, key).toBeTruthy()
      expect(arValue, key).not.toBe((en as Record<string, string>)[key])
      expect(arValue, key).toMatch(/[\u0600-\u06FF]/)
    }
  })

  it('has a label for every page-size preset and background pattern', () => {
    for (const preset of PAGE_SIZE_PRESETS) {
      expect((en as Record<string, string>)[`preset.${preset.id}`]).toBe(preset.label)
      expect(ar).toHaveProperty(`preset.${preset.id}`)
    }
    for (const pattern of PATTERN_KINDS) {
      expect(en).toHaveProperty(`pattern.${pattern}`)
      expect(ar).toHaveProperty(`pattern.${pattern}`)
    }
  })

  it('interpolates params in the new keys', () => {
    expect(translate('en', 'prop.objectsCount', { count: 3 })).toBe('3 objects')
    expect(translate('ar', 'dialog.export.range.all', { total: 5 })).toContain('5')
    expect(translate('en', 'dialog.pageSize.invalid', { min: 200, max: 8000 })).toContain('200')
    expect(translate('ar', 'settings.moveUp', { label: 'القلم' })).toContain('القلم')
  })
})

describe('slice 3 dictionaries (widgets, panels, presentation, instruments, catalogues, messages)', () => {
  const slice3 = Object.keys(en).filter((k) =>
    /^(widget|pages|resources|background|bgTemplate|drawer|present|instrument|editor|canvas|table|math|builtin|msg|colour|font)\./.test(k) ||
    ['common.dismiss', 'common.rename', 'common.delete', 'common.remove', 'common.update', 'common.name', 'common.section'].includes(k)
  )

  it('covers the new namespaces with real Arabic, not copies of English', () => {
    expect(slice3.length).toBeGreaterThanOrEqual(330)
    for (const key of slice3) {
      const arValue = (ar as Record<string, string>)[key]
      expect(arValue, key).toBeTruthy()
      // Font proper names stay in Latin script, like the language names.
      if (key === 'font.atkinson' || key === 'font.inter') continue
      expect(arValue, key).not.toBe((en as Record<string, string>)[key])
      expect(arValue, key).toMatch(/[\u0600-\u06FF]/)
    }
  })

  it('has a label for every builtin library and item, matching the English catalogue', async () => {
    const { BUILTIN_LIBRARIES } = await import('../../src/renderer/src/resources/builtins')
    for (const lib of BUILTIN_LIBRARIES) {
      expect((en as Record<string, string>)[`builtin.lib.${lib.id}`]).toBe(lib.name)
      expect(ar).toHaveProperty(`builtin.lib.${lib.id}`)
      for (const item of lib.items) {
        expect((en as Record<string, string>)[`builtin.item.${item.id}`]).toBe(item.name)
        expect(ar).toHaveProperty(`builtin.item.${item.id}`)
      }
    }
  })

  it('has a label for every math template, symbol group and symbol button', async () => {
    const { MATH_SYMBOL_GROUPS, MATH_TEMPLATES } = await import('../../src/renderer/src/core/math')
    for (const tpl of MATH_TEMPLATES) {
      expect((en as Record<string, string>)[`math.template.${tpl.id}`]).toBe(tpl.label)
      expect(ar).toHaveProperty(`math.template.${tpl.id}`)
    }
    for (const group of MATH_SYMBOL_GROUPS) {
      expect((en as Record<string, string>)[`math.group.${group.id}`]).toBe(group.name)
      for (const item of group.items) {
        expect((en as Record<string, string>)[`math.symbol.${item.id}`]).toBe(item.title)
        expect(ar).toHaveProperty(`math.symbol.${item.id}`)
      }
    }
  })

  it('has a label for every background template and font option', async () => {
    const { TEMPLATES } = await import('../../src/renderer/src/ui/panels/BackgroundPanel')
    for (const tpl of TEMPLATES) {
      expect((en as Record<string, string>)[`bgTemplate.${tpl.id}`]).toBe(tpl.label)
      expect(ar).toHaveProperty(`bgTemplate.${tpl.id}`)
    }
    const { FONT_OPTIONS } = await import('../../src/renderer/src/core/text')
    for (const font of FONT_OPTIONS) {
      expect((en as Record<string, string>)[`font.${font.id}`]).toBe(font.label)
      expect(ar).toHaveProperty(`font.${font.id}`)
    }
  })

  it('interpolates params in the new keys', () => {
    expect(translate('en', 'present.label', { page: 2, total: 9 })).toBe('Presentation, page 2 of 9')
    expect(translate('ar', 'pages.deleteSectionMessageMany', { count: 4 })).toContain('4')
    expect(translate('en', 'widget.magnifierLabel', { factor: '2.5' })).toContain('2.5')
    expect(translate('ar', 'msg.importedPdfMany', { count: 3, name: 'درس.pdf' })).toContain('درس.pdf')
    expect(translate('en', 'editor.editCell', { row: 1, col: 2 })).toBe('Edit cell row 1, column 2')
  })
})

describe('native menu localisation (main/menu.ts)', () => {
  // Read the menu source so new items cannot silently ship untranslated.
  const menuSource = readFileSync(new URL('../../src/main/menu.ts', import.meta.url), 'utf8')
  const commandIds = [...new Set([...menuSource.matchAll(/item\('([^']+)'/g)].map((match) => match[1]))]
  const menuKeys = [...new Set([...menuSource.matchAll(/m\('(menu\.[a-zA-Z]+)'/g)].map((match) => match[1]))]

  it('every command id used in the menu has a label in both locales', () => {
    expect(commandIds.length).toBe(64)
    for (const id of commandIds) {
      expect(en, `command.${id}`).toHaveProperty(`command.${id}`)
      expect(ar, `command.${id}`).toHaveProperty(`command.${id}`)
      expect((ar as Record<string, string>)[`command.${id}`].trim()).not.toBe('')
    }
  })

  it('every menu.* key referenced in menu.ts exists in both locales with real Arabic', () => {
    expect(menuKeys.length).toBe(22)
    // No orphan menu.* keys in the dictionaries either.
    expect(Object.keys(en).filter((k) => k.startsWith('menu.')).sort()).toEqual([...menuKeys].sort())
    for (const key of menuKeys) {
      expect(en, key).toHaveProperty(key)
      const arValue = (ar as Record<string, string>)[key]
      expect(arValue, key).toBeTruthy()
      expect(arValue.trim(), key).not.toBe('')
      expect(arValue, key).toMatch(/[\u0600-\u06FF]/)
      expect(arValue, key).not.toBe((en as Record<string, string>)[key])
    }
  })

  it('interpolates {app} in About/Hide/Quit', () => {
    expect(translate('en', 'menu.aboutApp', { app: 'TeachBoard' })).toBe('About TeachBoard')
    expect(translate('ar', 'menu.aboutApp', { app: 'TeachBoard' })).toBe('حول TeachBoard')
    expect(translate('ar', 'menu.hideApp', { app: 'TeachBoard' })).toContain('TeachBoard')
    expect(translate('ar', 'menu.quitApp', { app: 'TeachBoard' })).toContain('TeachBoard')
  })

  it('has no hardcoded English menu labels left in menu.ts', () => {
    expect(menuSource.match(/label: '[A-Z][^']*'/g)).toBeNull()
  })
})

describe('native dialog localisation (main/index.ts)', () => {
  // Read the main-process source so new dialogs cannot silently ship in English.
  const mainSource = readFileSync(new URL('../../src/main/index.ts', import.meta.url), 'utf8')
  const referenced = [...new Set([...mainSource.matchAll(/nativeText\('([a-zA-Z.]+)'/g)].map((match) => match[1]))]
  const nativeKeys = referenced.filter((key) => key.startsWith('native.'))

  it('every key referenced by native dialogs exists in both locales with real Arabic', () => {
    expect(nativeKeys.length).toBe(16)
    expect(referenced.sort()).toEqual(
      [...nativeKeys, 'common.cancel', 'common.save', 'dialog.export.title'].sort()
    )
    // No orphan native.* keys in the dictionaries either.
    expect(Object.keys(en).filter((k) => k.startsWith('native.')).sort()).toEqual([...nativeKeys].sort())
    for (const key of referenced) {
      expect(en, key).toHaveProperty(key)
      const arValue = (ar as Record<string, string>)[key]
      expect(arValue, key).toBeTruthy()
      expect(arValue.trim(), key).not.toBe('')
      expect(arValue, key).toMatch(/[؀-ۿ]/)
      expect(arValue, key).not.toBe((en as Record<string, string>)[key])
    }
  })

  it('interpolates params in unsaved-changes and error messages', () => {
    expect(translate('en', 'native.unsavedMessage', { name: 'Algebra' })).toContain('“Algebra”')
    expect(translate('ar', 'native.unsavedMessage', { name: 'Algebra' })).toContain('«Algebra»')
    expect(translate('ar', 'native.errorOnlyFiles', { description: 'TeachBoard', ext: '.tb' })).toContain('(*.tb)')
    expect(translate('ar', 'native.errorTooLargeImport', { name: 'big.pdf' })).toContain('big.pdf')
  })

  it('has no hardcoded English dialog titles, buttons, filters or user errors left', () => {
    expect(mainSource.match(/(?:title|buttonLabel): '[A-Z][^']*'/g)).toBeNull()
    expect(mainSource.match(/name: '[A-Z][^']*', extensions/g)).toBeNull()
    // The only remaining literal throw is the internal IPC type check, never a dialog.
    expect(mainSource.match(/throw new Error\('[^']*'\)/g)).toEqual(["throw new Error('Expected binary data')"])
    expect(mainSource).not.toContain("'Untitled Lesson'")
  })
})
