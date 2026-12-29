import {
  ArrowDownWideNarrow,
  ChevronDown,
  ChevronsUp,
  ChevronUp,
  Equal,
  CircleCheck,
  CircleDashed,
  CircleDot,
  ListFilter,
  Search,
  RefreshCw,
  X,
} from 'lucide-react'
import { useState, useEffect, type ReactNode } from 'react'
import {
  statuses,
  priorities,
  sortOrders,
  type Status,
  type Priority,
  type Filters,
} from '../../shared/tickets'

const labels = {
  urgent: 'Urgent',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  open: 'Open',
  in_progress: 'In progress',
  resolved: 'Resolved',
  active: 'Active',
  priority: 'Priority first',
  newest: 'Newest first',
  oldest: 'Oldest first',
}
const icons = {
  urgent: ChevronsUp,
  high: ChevronUp,
  medium: Equal,
  low: ChevronDown,
  open: CircleDot,
  in_progress: CircleDashed,
  resolved: CircleCheck,
}

export function Marker({ value }: { value: Priority | Status }) {
  const Icon = icons[value]
  return (
    <Icon
      className={'marker ' + value}
      aria-hidden
      size={16}
      strokeWidth={priorities.includes(value as Priority) ? 2.6 : 2}
    />
  )
}

export function Badge({ value }: { value: Priority | Status }) {
  return (
    <span className={'badge ' + value}>
      <Marker value={value} />
      {labels[value]}
    </span>
  )
}

type SelectProps<T extends string> = {
  label: string
  value: T
  items: readonly T[]
  change: (v: T) => void
  icon: ReactNode
  emptyLabel?: string
  error?: string
}

export function Select<T extends string>({
  label,
  value,
  items,
  change,
  icon,
  emptyLabel,
  error,
}: SelectProps<T>) {
  return (
    <label className={'field ' + (emptyLabel ? 'filter' : '')}>
      {!emptyLabel && label}
      <span className="select-shell">
        {icon}
        <select
          className="control"
          title={value === 'active' ? 'Open and in-progress tickets' : label}
          aria-label={label}
          aria-invalid={!!error}
          value={value}
          onChange={(e) => change(e.target.value as T)}
        >
          {items.map((v) => (
            <option key={v} value={v}>
              {v ? labels[v as keyof typeof labels] : emptyLabel}
            </option>
          ))}
        </select>
        <ChevronDown className="caret" size={16} aria-hidden />
      </span>
      {error && <small role="alert">{error}</small>}
    </label>
  )
}

export function Toolbar({
  filters,
  change,
  refresh,
  busy,
}: {
  filters: Filters
  change: (f: Filters) => void
  refresh: () => void
  busy: boolean
}) {
  const [text, setText] = useState(filters.q ?? '')
  function apply(q: string) {
    if (q.trim() !== (filters.q ?? '')) change({ ...filters, q: q.trim() || undefined })
  }
  useEffect(() => {
    const timer = setTimeout(() => apply(text), 300)
    return () => clearTimeout(timer)
  }, [text, filters])
  return (
    <div className="toolbar">
      <div className="relative grow min-w-0">
        <Search className="search-icon" size={19} />
        <input
          className="control search"
          aria-label="Search tickets"
          maxLength={200}
          placeholder="Search text, tags or ID"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') apply(text)
          }}
        />
        {text && (
          <button
            className="clear"
            aria-label="Clear search"
            onClick={() => {
              setText('')
              apply('')
            }}
          >
            <X size={16} />
          </button>
        )}
      </div>
      <Select
        emptyLabel="All tickets"
        label="Filter status"
        items={['active', ...statuses, ''] as const}
        value={filters.status ?? ''}
        icon={<CircleDashed size={17} />}
        change={(status) => change({ ...filters, status: status || undefined })}
      />
      <Select
        emptyLabel="All priorities"
        label="Filter priority"
        items={['', ...priorities] as const}
        value={filters.priority ?? ''}
        icon={<ListFilter size={18} />}
        change={(priority) => change({ ...filters, priority: priority || undefined })}
      />
      <Select
        emptyLabel="Sort tickets"
        label="Sort tickets"
        items={sortOrders}
        value={filters.sort ?? 'priority'}
        icon={<ArrowDownWideNarrow size={17} />}
        change={(sort) => change({ ...filters, sort })}
      />
      <button
        className="secondary refresh"
        title="Refresh queue"
        aria-label="Refresh queue"
        disabled={busy}
        onClick={refresh}
      >
        <RefreshCw size={17} className={busy ? 'animate-spin' : ''} />
      </button>
    </div>
  )
}
