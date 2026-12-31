import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'
import type { CSSProperties, KeyboardEvent, ReactNode, RefObject } from 'react'

type AnchorRect = { left: number; top: number; bottom: number; width: number }
const readRect = (el: HTMLElement | null): AnchorRect | null => {
  if (!el) return null
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, bottom: r.bottom, width: r.width }
}

function useMenuRect(anchor: RefObject<HTMLElement | null>) {
  const [rect, setRect] = useState<AnchorRect | null>(null)
  const isOpen = rect !== null
  useEffect(() => {
    if (!isOpen) return
    const sync = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('.menuPop')) return
      setRect(readRect(anchor.current))
    }
    window.addEventListener('resize', sync)
    window.addEventListener('scroll', sync, true)
    return () => { window.removeEventListener('resize', sync); window.removeEventListener('scroll', sync, true) }
  }, [isOpen, anchor])
  const openMenu = useCallback(() => setRect(readRect(anchor.current)), [anchor])
  const closeMenu = useCallback(() => setRect(null), [])
  return { rect, isOpen, openMenu, closeMenu }
}

function useOutsideClose(isOpen: boolean, anchor: RefObject<HTMLElement | null>, menu: RefObject<HTMLElement | null>, closeMenu: () => void) {
  useEffect(() => {
    if (!isOpen) return
    const down = (e: PointerEvent) => {
      const target = e.target as Node
      if (anchor.current?.contains(target) || menu.current?.contains(target)) return
      closeMenu()
    }
    window.addEventListener('pointerdown', down, true)
    return () => window.removeEventListener('pointerdown', down, true)
  }, [isOpen, anchor, menu, closeMenu])
}

function menuStyle(rect: AnchorRect): CSSProperties {
  const gap = 4, margin = 8
  const below = window.innerHeight - rect.bottom - margin
  const above = rect.top - margin
  const flip = below < 220 && above > below
  const maxHeight = Math.min(300, Math.max(96, (flip ? above : below) - gap))
  const left = Math.max(margin, Math.min(rect.left, window.innerWidth - rect.width - margin))
  return flip
    ? { left, bottom: window.innerHeight - rect.top + gap, width: rect.width, maxHeight }
    : { left, top: rect.bottom + gap, width: rect.width, maxHeight }
}

export type SelectOption = { value: string; label: string }

/** 统一下拉选择菜单（替代原生 select 弹层，深色面板样式与应用内右键菜单一致）。 */
export function SelectMenu({ value, options, onChange, ariaLabel, icon, disabled, className }: {
  value: string; options: SelectOption[]; onChange: (value: string) => void
  ariaLabel: string; icon?: ReactNode; disabled?: boolean; className?: string
}) {
  const trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null)
  const listId = useId()
  const { rect, isOpen, openMenu, closeMenu } = useMenuRect(trigger)
  const [active, setActive] = useState(0)
  useOutsideClose(isOpen, trigger, menu, closeMenu)
  const currentIndex = Math.max(0, options.findIndex(o => o.value === value))
  const current = options.find(o => o.value === value)
  useEffect(() => {
    if (!isOpen) return
    menu.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [isOpen, active])
  const show = (index = currentIndex) => { setActive(index); openMenu() }
  const choose = (next: string) => { closeMenu(); trigger.current?.focus(); if (next !== value) onChange(next) }
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        if (options.length) show(e.key === 'ArrowUp' ? options.length - 1 : currentIndex)
      }
      return
    }
    if (e.key === 'Escape') { e.preventDefault(); closeMenu() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => Math.min(options.length - 1, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(0, i - 1)) }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0) }
    else if (e.key === 'End') { e.preventDefault(); setActive(options.length - 1) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (options[active]) choose(options[active].value) }
    else if (e.key === 'Tab') closeMenu()
  }
  return <>
    <button type="button" ref={trigger} disabled={disabled}
      className={'selectWrap' + (className ? ' ' + className : '') + (isOpen ? ' open' : '')}
      aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={isOpen} aria-controls={isOpen ? listId : undefined}
      onClick={() => { if (isOpen) closeMenu(); else show() }} onKeyDown={onKeyDown}>
      {icon}
      <span className="selectValue">{current?.label ?? value}</span>
      <ChevronDown size={14} className="selectChevron" />
    </button>
    {isOpen && rect && createPortal(
      <div ref={menu} id={listId} className="menuPop" role="listbox" aria-label={ariaLabel} style={menuStyle(rect)}>
        {options.map((o, i) => (
          <button key={o.value} type="button" role="option" aria-selected={o.value === value} data-idx={i}
            className={'menuItem' + (i === active ? ' active' : '') + (o.value === value ? ' selected' : '')}
            onMouseEnter={() => setActive(i)} onMouseDown={e => e.preventDefault()} onClick={() => choose(o.value)}>
            <span>{o.label}</span>{o.value === value && <Check size={13} className="menuCheck" />}
          </button>
        ))}
        {!options.length && <div className="menuEmpty">暂无可选项</div>}
      </div>, document.body)}
  </>
}

/** 可输入 + 可选择的下拉组合框（替代原生 datalist 弹层，弹层与下拉选择菜单共用样式）。 */
export function ComboBox({ value, options, onChange, placeholder, ariaLabel, disabled, autoFocus }: {
  value: string; options: string[]; onChange: (value: string) => void
  placeholder?: string; ariaLabel?: string; disabled?: boolean; autoFocus?: boolean
}) {
  const box = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), menu = useRef<HTMLDivElement>(null)
  const listId = useId()
  const { rect, isOpen, openMenu, closeMenu } = useMenuRect(box)
  const [active, setActive] = useState(-1)
  const [searching, setSearching] = useState(false)
  useOutsideClose(isOpen, box, menu, closeMenu)
  const query = value.trim().toLowerCase()
  // 主动展开（点击/下拉按钮/方向键）列出全部选项；只有正在输入时才按关键字过滤
  const filtered = searching && query ? options.filter(o => o.toLowerCase().includes(query)) : options
  useEffect(() => {
    if (!isOpen || active < 0) return
    menu.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [isOpen, active])
  const choose = (next: string) => { onChange(next); setSearching(false); setActive(-1); closeMenu(); input.current?.focus() }
  const show = () => { setSearching(false); setActive(-1); openMenu() }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') { if (isOpen) { e.preventDefault(); closeMenu() } return }
    if (e.key === 'Tab') { closeMenu(); return }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!isOpen) { show(); return }
      if (!filtered.length) return
      setActive(i => e.key === 'ArrowDown' ? (i + 1) % filtered.length : (i <= 0 ? filtered.length - 1 : i - 1))
      return
    }
    if (e.key === 'Enter' && isOpen && active >= 0 && filtered[active]) { e.preventDefault(); choose(filtered[active]) }
  }
  return <>
    <div className="comboBox" ref={box}>
      <input ref={input} value={value} placeholder={placeholder} disabled={disabled} autoFocus={autoFocus} autoComplete="off"
        role="combobox" aria-label={ariaLabel} aria-expanded={isOpen} aria-controls={isOpen ? listId : undefined} aria-autocomplete="list"
        onChange={e => { onChange(e.target.value); setSearching(true); setActive(-1); if (!isOpen) openMenu() }}
        onClick={() => { if (!isOpen) show() }} onKeyDown={onKeyDown} />
      <button type="button" className="comboToggle" tabIndex={-1} aria-label="展开选项" disabled={disabled}
        onMouseDown={e => e.preventDefault()}
        onClick={() => { if (isOpen) closeMenu(); else { show(); input.current?.focus() } }}>
        <ChevronDown size={14} />
      </button>
    </div>
    {isOpen && rect && createPortal(
      <div ref={menu} id={listId} className="menuPop" role="listbox" aria-label={ariaLabel ?? '选项'} style={menuStyle(rect)}>
        {filtered.map((o, i) => (
          <button key={o} type="button" role="option" aria-selected={o === value} data-idx={i}
            className={'menuItem' + (i === active ? ' active' : '') + (o === value ? ' selected' : '')}
            onMouseEnter={() => setActive(i)} onMouseDown={e => e.preventDefault()} onClick={() => choose(o)}>
            <span>{o}</span>{o === value && <Check size={13} className="menuCheck" />}
          </button>
        ))}
        {!filtered.length && <div className="menuEmpty">{searching && value.trim() ? `没有匹配的素材库，将使用输入的「${value.trim()}」` : '暂无可选项，直接输入名称即可'}</div>}
      </div>, document.body)}
  </>
}
