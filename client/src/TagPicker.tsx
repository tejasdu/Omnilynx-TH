import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, Plus, Tag, X } from 'lucide-react'
import { normalizeTags, validate } from '../../shared/tickets'

type Props = {
  selected: string[]
  input: string
  onChange: (tags: string[], input: string) => void
  error?: string
}

// Include unfinished input on Save, even when the agent hasn't pressed Enter.
export function draftTags(selected: string[], input: string) {
  return normalizeTags([...selected, ...input.split(',').filter((part) => part.trim())])
}

export function TagPicker({ selected, input, onChange, error }: Props) {
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const [catalog, setCatalog] = useState<string[]>([])
  const [unavailable, setUnavailable] = useState(false)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [above, setAbove] = useState(false)

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    fetch('/api/tags', { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error()
        return response.json()
      })
      .then((tags) => {
        if (controller.signal.aborted) return
        setCatalog(tags)
        setUnavailable(false)
      })
      .catch(() => {
        if (!controller.signal.aborted) setUnavailable(true)
      })
    return () => controller.abort()
  }, [open])

  const query = input.trim().toLowerCase()
  const choices = catalog.filter((tag) => !selected.includes(tag) && tag.includes(query))
  const canAdd = Boolean(query) && !selected.includes(query) && !choices.includes(query)
  const options = canAdd ? [query, ...choices] : choices

  function showOptions() {
    const rect = field.current!.getBoundingClientRect()
    setAbove(window.innerHeight - rect.bottom < 230 && rect.top > 220)
    setActive(-1)
    setOpen(true)
  }

  function add(value: string) {
    const next = draftTags(selected, value)
    if (validate({ tags: next }).tags) {
      onChange(selected, value)
      return
    }
    onChange(next, '')
    setActive(-1)
    setOpen(false)
  }

  return (
    <div className="field">
      <label htmlFor={id}>Tags</label>
      <div className="relative">
        <Tag size={16} className="tag-icon" />
        <input
          id={id}
          ref={field}
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-controls={id + '-options'}
          aria-expanded={open}
          aria-activedescendant={open && options[active] ? id + '-' + active : undefined}
          aria-invalid={!!error}
          aria-describedby={error ? id + '-error' : undefined}
          className="control tags"
          value={input}
          placeholder="Choose or create a tag"
          onFocus={showOptions}
          onClick={showOptions}
          onBlur={() => setOpen(false)}
          onChange={(event) => {
            onChange(selected, event.target.value)
            showOptions()
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape') {
              setOpen(false)
              onChange(selected, '')
            } else if (event.key === 'Enter' || event.key === ',') {
              event.preventDefault()
              add(open && options[active] ? options[active] : input)
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              if (!open) showOptions()
              const index =
                event.key === 'ArrowDown'
                  ? Math.min(active + 1, options.length - 1)
                  : Math.max(active - 1, 0)
              setActive(index)
              document.getElementById(id + '-' + index)?.scrollIntoView({ block: 'nearest' })
            }
          }}
        />
        <button
          type="button"
          className="tag-action"
          aria-label={query ? 'Add tag' : 'Show tags'}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (query) add(input)
            else if (open) setOpen(false)
            else {
              field.current?.focus()
              showOptions()
            }
          }}
        >
          {query ? <Plus size={17} /> : <ChevronDown size={16} />}
        </button>
        <div
          role="listbox"
          id={id + '-options'}
          aria-label="Available tags"
          hidden={!open}
          className={'tag-options ' + (above ? 'above' : '')}
        >
          {options.map((tag, index) => (
            <div
              key={tag}
              role="option"
              id={id + '-' + index}
              aria-selected={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => add(tag)}
            >
              {canAdd && index === 0 ? 'Create “' + tag + '”' : tag}
            </div>
          ))}
          {!options.length && <div className="hint">{query ? 'Already added' : 'Type a new tag'}</div>}
        </div>
      </div>
      {error && (
        <small id={id + '-error'} role="alert">
          {error}
        </small>
      )}
      {unavailable && <span className="hint">Suggestions unavailable. You can still type a tag.</span>}
      <div className="tag-chips">
        {selected.map((tag) => (
          <span key={tag}>
            {tag}
            <button
              type="button"
              aria-label={'Remove ' + tag}
              onClick={() =>
                onChange(
                  selected.filter((value) => value !== tag),
                  input,
                )
              }
            >
              <X size={14} />
            </button>
          </span>
        ))}
      </div>
    </div>
  )
}
