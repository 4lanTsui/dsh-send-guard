/**
 * Send guard: plain Enter no longer sends a composer draft immediately.
 *
 * The first Enter on a non-empty draft is swallowed and a small confirmation
 * card appears above the composer. Pressing Enter again (after a short delay)
 * lets the composer's own Enter handling send exactly as before; Esc, typing,
 * clicking Cancel, or waiting out the window cancels the confirmation.
 * Shift+Enter keeps its newline, Ctrl/Cmd+Enter sends immediately, and an open
 * `/` or `@` trigger menu keeps Enter for picking its highlighted row.
 */
window.__ModuleLoader__.load({
  id: '@local/send-guard',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** How long the confirmation stays armed. */
    const CONFIRM_WINDOW_MS = 4000
    /** Version reported by the diagnostics handle. */
    const VERSION = '1.1.0'
    /** A second Enter earlier than this cannot be a deliberate confirmation. */
    const CONFIRM_MIN_DELAY_MS = 300
    /** Countdown refresh interval for the visible progress bar. */
    const TICK_MS = 100
    /** Locale namespace owned by this plugin. */
    const NS = 'send-guard'

    const EN = {
      title: 'Send this message?',
      hint: 'Press Enter again to send · Esc to cancel',
      send: 'Send',
      cancel: 'Cancel',
      aria: 'Send confirmation',
    }
    const ZH = {
      title: '确认发送这条消息？',
      hint: '再按一次 Enter 发送 · Esc 取消',
      send: '发送',
      cancel: '取消',
      aria: '发送二次确认',
    }

    const CSS = `.csg-root {
  position: fixed;
  z-index: 60;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 300px;
  max-width: min(560px, calc(100vw - 32px));
  padding: 9px 10px 9px 12px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 10px;
  background: var(--dsw-alias-bg-overlay);
  box-shadow: 0 6px 24px rgb(0 0 0 / 18%);
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 18px;
  pointer-events: auto;
}
.csg-dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--dsw-alias-state-warn-primary);
}
.csg-text { flex: 1 1 auto; min-width: 0; }
.csg-title { font-weight: 600; }
.csg-hint {
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 16px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.csg-actions { flex: none; display: flex; align-items: center; gap: 6px; }
.csg-button {
  appearance: none;
  margin: 0;
  padding: 4px 10px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
}
.csg-button:hover { background: var(--dsw-alias-interactive-bg-hover); }
.csg-button:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color);
  outline-offset: 1px;
}
.csg-button-send {
  border-color: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-brand-primary);
  font-weight: 600;
}
.csg-progress {
  position: absolute;
  left: 0;
  bottom: 0;
  height: 2px;
  border-radius: 0 0 10px 10px;
  background: var(--dsw-alias-brand-primary);
  opacity: 0.7;
  pointer-events: none;
}
`

    // ---------------------------------------------------------------- state

    /** @type {{ editor: HTMLElement, until: number, left: number, width: number, cardTop: number, cardBottom: number, viewportHeight: number } | null} */
    let pending = null
    let pendingTimer = 0
    let bypassDepth = 0
    /** Live locale service, when the shell composed one. */
    let localeService
    /** First reason the guard had to stand down, for the console and diagnostics. */
    let degradedReason = null
    const subscribers = new Set()

    function emit() {
      for (const fn of Array.from(subscribers)) {
        try { fn() } catch { /* a broken subscriber must not break the gate */ }
      }
    }

    function subscribe(fn) {
      subscribers.add(fn)
      return () => { subscribers.delete(fn) }
    }

    function snapshot() {
      return pending
    }

    function clearPending() {
      if (pendingTimer !== 0) {
        window.clearTimeout(pendingTimer)
        pendingTimer = 0
      }
      if (pending === null) return
      pending = null
      emit()
    }

    function arm(editor) {
      if (pendingTimer !== 0) window.clearTimeout(pendingTimer)
      const rect = editor.getBoundingClientRect()
      const card = editor.closest('[data-composer-card]')
      const cardRect = card === null ? rect : card.getBoundingClientRect()
      pending = {
        editor,
        until: Date.now() + CONFIRM_WINDOW_MS,
        left: rect.left + rect.width / 2,
        width: cardRect.width,
        cardTop: cardRect.top,
        cardBottom: cardRect.bottom,
        viewportHeight: window.innerHeight,
      }
      pendingTimer = window.setTimeout(() => {
        pendingTimer = 0
        clearPending()
      }, CONFIRM_WINDOW_MS)
      emit()
    }

    // -------------------------------------------------------------- reading

    /** True when the composer draft has no text and no inline token. */
    function draftIsEmpty(editor) {
      const text = (editor.textContent || '').replace(/[\s\u200b\u200c\u200d\ufeff]/gu, '')
      if (text !== '') return false
      return editor.querySelector('[data-composer-chip],[data-composer-command],[data-composer-quote],img') === null
    }

    /** True while the `/` or `@` trigger menu is on screen (Enter picks a row there). */
    function triggerMenuIsOpen() {
      const menu = document.querySelector('[data-trigger-menu]')
      return menu !== null && menu.getClientRects().length > 0
    }

    // ------------------------------------------------------------- gestures

    /** Composer dictionary labels that submit the draft rather than stop the turn. */
    function submitLabels() {
      return localeLabels(['input.send', 'input.send.queue', 'input.send.steer', 'input.continue'])
    }

    /** Composer dictionary labels that stop or interrupt instead of submitting. */
    function stopLabels() {
      return localeLabels(['input.stop', 'input.sending'])
    }

    /** Translate composer keys, or null when the locale service is absent. */
    function localeLabels(keys) {
      const locale = localeService
      if (locale === undefined) return null
      try {
        const translate = locale.bind('conversation')
        const labels = keys
          .map(key => translate(key))
          .filter(label => typeof label === 'string' && label !== '' && !label.startsWith('input.'))
        return labels.length === 0 ? null : labels
      } catch {
        return null
      }
    }

    /**
     * Resolve the composer's submit control. The result carries the reason it
     * was not found, so a renamed DSH anchor degrades to native Enter instead
     * of swallowing the key.
     * @returns {{ button: HTMLButtonElement | null, reason: string | null }}
     */
    function resolveSubmit(editor) {
      const card = editor.closest('[data-composer-card]')
      if (card === null) return { button: null, reason: 'composer card anchor (data-composer-card) not found' }
      const buttons = Array.from(card.querySelectorAll('button'))
      const labels = submitLabels()
      if (labels !== null) {
        for (const button of buttons) {
          const label = button.getAttribute('aria-label')
          if (label !== null && labels.includes(label)) {
            return button.disabled
              ? { button: null, reason: 'composer submit control is disabled' }
              : { button, reason: null }
          }
        }
        return { button: null, reason: 'no composer control carries a known submit label' }
      }
      const blocked = stopLabels()
      let action = null
      for (const button of buttons) {
        const label = button.getAttribute('aria-label')
        if (label === null || label === '') continue
        if (blocked !== null && blocked.includes(label)) continue
        action = button
      }
      if (action === null) return { button: null, reason: 'no named composer control found' }
      return action.disabled
        ? { button: null, reason: 'composer submit control is disabled' }
        : { button: action, reason: null }
    }

    /** Remember and report the first reason the guard had to stand down. */
    function degrade(reason) {
      if (degradedReason === reason) return
      degradedReason = reason
      console.warn(
        `[send-guard] Enter is left native: ${reason}. `
        + 'The plugin cannot drive this composer, so it never blocks the key. '
        + 'Update the plugin if DSH changed its composer markup.',
      )
    }

    /** Deliver the draft through the composer's own Enter handling. */
    function dispatchEnter(editor) {
      bypassDepth += 1
      try {
        editor.focus()
        editor.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Enter',
          code: 'Enter',
          bubbles: true,
          cancelable: true,
        }))
      } finally {
        bypassDepth -= 1
      }
    }

    /**
     * Send the armed draft through the composer's submit control, so the send
     * path, delivery mode, and validation all remain the composer's own.
     * Falls back to its Enter gesture when no submit control is reachable.
     */
    function submitNow() {
      const editor = pending === null ? null : pending.editor
      clearPending()
      if (editor === null) return
      const submit = resolveSubmit(editor)
      if (submit.button !== null) {
        submit.button.click()
        return
      }
      degrade(submit.reason)
      dispatchEnter(editor)
    }

    function onKeyDown(event) {
      if (bypassDepth > 0) return
      if (pending !== null && !pending.editor.isConnected) clearPending()
      const target = event.target
      if (!(target instanceof Element)) return
      const editor = target.closest('[data-composer-input]')
      if (editor === null) return

      if (event.key === 'Escape') {
        if (pending === null) return
        event.preventDefault()
        event.stopImmediatePropagation()
        clearPending()
        return
      }

      if (event.key !== 'Enter') {
        // Continuing to type means the draft was not finished: drop the prompt.
        if (pending !== null && !event.ctrlKey && !event.metaKey && !event.altKey
          && typeof event.key === 'string' && event.key.length === 1) {
          clearPending()
        }
        return
      }

      // Shift+Enter is the newline gesture; Ctrl/Cmd+Enter is the deliberate
      // fast path. Both keep the composer's native meaning.
      if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) {
        if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) clearPending()
        return
      }

      if (event.isComposing || event.keyCode === 229) return
      if (editor.hasAttribute('data-composer-composing')) return
      if (triggerMenuIsOpen()) return

      // Fail safe: the guard refuses to swallow an Enter it cannot complete
      // itself. A renamed anchor or a missing submit control therefore keeps
      // the composer's native Enter behavior instead of breaking the input.
      const submit = resolveSubmit(editor)
      if (submit.button === null) {
        if (pending !== null) clearPending()
        degrade(submit.reason)
        return
      }
      degradedReason = null

      if (pending !== null) {
        if (event.repeat) {
          // A held-down Enter must never confirm by itself.
          event.preventDefault()
          event.stopImmediatePropagation()
          return
        }
        const armed = pending
        const now = Date.now()
        const sameEditor = armed.editor === editor
        const withinWindow = sameEditor && now < armed.until
        const elapsed = now - (armed.until - CONFIRM_WINDOW_MS)
        if (withinWindow && elapsed >= CONFIRM_MIN_DELAY_MS) {
          event.preventDefault()
          event.stopImmediatePropagation()
          submitNow()
          return
        }
        clearPending()
        if (withinWindow) {
          // Pressed again too fast: stay armed instead of confirming.
          arm(editor)
          event.preventDefault()
          event.stopImmediatePropagation()
          return
        }
      }

      if (draftIsEmpty(editor)) return

      event.preventDefault()
      event.stopImmediatePropagation()
      arm(editor)
    }

    // ---------------------------------------------------------------- view

    function ConfirmChip(props) {
      const t = props.t
      const [state, setState] = React.useState(snapshot())
      const [tick, setTick] = React.useState(0)

      React.useEffect(() => subscribe(() => setState(snapshot())), [])
      React.useEffect(() => {
        if (state === null) return undefined
        const handle = window.setInterval(() => setTick(value => value + 1), TICK_MS)
        return () => { window.clearInterval(handle) }
      }, [state === null])

      if (state === null) return null

      const remaining = Math.max(0, state.until - Date.now())
      const ratio = Math.max(0, Math.min(1, remaining / CONFIRM_WINDOW_MS))
      void tick

      // Prefer the space under the composer card; fall back to the space above.
      const placeBelow = state.viewportHeight - state.cardBottom > 120
      const style = {
        left: `${Math.round(state.left)}px`,
        transform: 'translateX(-50%)',
        width: `${Math.round(Math.min(state.width, 560))}px`,
        ...(placeBelow
          ? { top: `${Math.round(state.cardBottom + 8)}px`, bottom: 'auto' }
          : { bottom: `${Math.round(state.viewportHeight - state.cardTop + 8)}px`, top: 'auto' }),
      }

      return h('div', {
        className: 'csg-root',
        role: 'group',
        'aria-label': t('aria'),
        style,
      },
      h('style', null, CSS),
      h('span', { className: 'csg-dot', 'aria-hidden': true }),
      h('div', { className: 'csg-text' },
        h('div', { className: 'csg-title' }, t('title')),
        h('div', { className: 'csg-hint' }, t('hint'))),
      h('div', { className: 'csg-actions' },
        h('button', {
          type: 'button',
          className: 'csg-button csg-button-send',
          onMouseDown: event => { event.preventDefault() },
          onClick: submitNow,
        }, t('send')),
        h('button', {
          type: 'button',
          className: 'csg-button',
          onMouseDown: event => { event.preventDefault() },
          onClick: () => { clearPending() },
        }, t('cancel'))),
      h('div', {
        className: 'csg-progress',
        style: { width: `${Math.round(ratio * 100)}%` },
        'aria-hidden': true,
      }))
    }

    // ---------------------------------------------------------------- entry

    function installText(ctx) {
      const locale = ctx.get('locale')
      if (locale === undefined) {
        const prefersChinese = String(navigator.language || '').toLowerCase().startsWith('zh')
        const dict = prefersChinese ? ZH : EN
        return key => dict[key] ?? key
      }
      localeService = locale
      ctx.effect(() => {
        const disposers = [locale.register(NS, 'en', EN), locale.register(NS, 'zh', ZH)]
        return () => { for (const dispose of disposers) dispose() }
      }, 'send-guard: dictionaries')
      const translate = locale.bind(NS)
      return key => {
        const value = translate(key)
        return value === key ? (EN[key] ?? key) : value
      }
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const t = installText(ctx)

        ctx.effect(() => {
          document.addEventListener('keydown', onKeyDown, true)
          return () => {
            document.removeEventListener('keydown', onKeyDown, true)
            clearPending()
            if (window.__DSH_SEND_GUARD__ !== undefined) delete window.__DSH_SEND_GUARD__
          }
        }, 'send-guard: composer Enter gate')

        // Read-only diagnostics: run `__DSH_SEND_GUARD__.state()` in the page
        // console when Enter seems to have stopped working.
        if (window.__DSH_SEND_GUARD__ === undefined) {
          Object.defineProperty(window, '__DSH_SEND_GUARD__', {
            configurable: true,
            value: Object.freeze({
              version: VERSION,
              state() {
                const editor = document.querySelector('[data-composer-input]')
                const submit = editor === null ? null : resolveSubmit(editor)
                return {
                  version: VERSION,
                  armed: pending !== null,
                  degraded: degradedReason,
                  composerFound: editor !== null,
                  submitControlFound: submit !== null && submit.button !== null,
                  submitReason: submit === null ? 'no composer' : submit.reason,
                }
              },
            }),
          })
        }

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'send-guard',
          order: 900,
        }, () => h(ConfirmChip, { t })))
      },
    }
  },
})
