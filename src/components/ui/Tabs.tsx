import {
  createContext,
  useContext,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'

type TabsContextValue = {
  value: string
  onChange: (value: string) => void
}

const TabsContext = createContext<TabsContextValue | null>(null)

function useTabsContext() {
  const context = useContext(TabsContext)
  if (!context) {
    throw new Error('Tabs components must be used within a Tabs component')
  }
  return context
}

type TabsProps = {
  defaultValue: string
  children: ReactNode
  className?: string
  onChange?: (value: string) => void
}

export function Tabs({ defaultValue, children, className, onChange }: TabsProps) {
  const [value, setValue] = useState(defaultValue)

  function handleChange(nextValue: string) {
    setValue(nextValue)
    onChange?.(nextValue)
  }

  return (
    <TabsContext.Provider value={{ value, onChange: handleChange }}>
      <div className={className}>{children}</div>
    </TabsContext.Provider>
  )
}

type TabListProps = {
  children: ReactNode
  className?: string
  label?: string
}

/**
 * WAI-ARIA tabs: a real tablist, roving tabindex, and ←/→/Home/End support.
 * Panels stay unmounted when inactive (the app's tables are heavy), so no
 * aria-controls is emitted — aria-controls is optional in the APG pattern.
 */
export function TabList({
  children,
  className,
  label = 'Sections',
}: TabListProps) {
  const { value, onChange } = useTabsContext()

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const isNext = event.key === 'ArrowRight' || event.key === 'ArrowDown'
    const isPrev = event.key === 'ArrowLeft' || event.key === 'ArrowUp'
    const isHome = event.key === 'Home'
    const isEnd = event.key === 'End'
    if (!isNext && !isPrev && !isHome && !isEnd) return

    const tabs = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(
        '[role="tab"]:not([disabled])',
      ),
    )
    if (tabs.length === 0) return

    event.preventDefault()
    const currentIndex = tabs.indexOf(document.activeElement as HTMLButtonElement)
    const safeIndex = currentIndex < 0 ? tabs.findIndex((tab) => tab.dataset.value === value) : currentIndex
    let nextIndex = safeIndex < 0 ? 0 : safeIndex

    if (isNext) nextIndex = (nextIndex + 1) % tabs.length
    if (isPrev) nextIndex = (nextIndex - 1 + tabs.length) % tabs.length
    if (isHome) nextIndex = 0
    if (isEnd) nextIndex = tabs.length - 1

    const nextTab = tabs[nextIndex]
    nextTab.focus()
    onChange(nextTab.dataset.value ?? value)
  }

  return (
    <div
      role="tablist"
      aria-label={label}
      aria-orientation="horizontal"
      className={`flex flex-wrap gap-1 ${className ?? ''}`}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  )
}

type TabTriggerProps = {
  value: string
  children: ReactNode
  disabled?: boolean
  className?: string
}

const triggerBaseStyles =
  'inline-flex min-h-10 items-center justify-center whitespace-nowrap rounded-lg border-2 px-3 py-1.5 text-sm font-semibold transition-colors border-cream-300 bg-cream-50 text-ink-700 hover:border-gold-400 hover:bg-gold-50 disabled:cursor-not-allowed disabled:opacity-50'

const activeStyles = 'border-brand-600 bg-brand-100/60 text-brand-800'

export function TabTrigger({
  value,
  children,
  disabled,
  className,
}: TabTriggerProps) {
  const { value: activeValue, onChange } = useTabsContext()
  const isActive = activeValue === value

  return (
    <button
      type="button"
      role="tab"
      id={`tab-${value}`}
      data-value={value}
      aria-selected={isActive}
      tabIndex={isActive ? 0 : -1}
      disabled={disabled}
      className={`${triggerBaseStyles} ${isActive ? activeStyles : ''} ${className ?? ''}`}
      onClick={() => !disabled && onChange(value)}
    >
      {children}
    </button>
  )
}

type TabContentProps = {
  value: string
  children: ReactNode
  className?: string
}

export function TabContent({ value, children, className }: TabContentProps) {
  const { value: activeValue } = useTabsContext()
  const isActive = activeValue === value

  if (!isActive) return null

  return (
    <div
      role="tabpanel"
      id={`tabpanel-${value}`}
      aria-labelledby={`tab-${value}`}
      tabIndex={0}
      className={className}
    >
      {children}
    </div>
  )
}
