import { useState } from 'react'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { GripVertical, ListVideo, Plus, X } from 'lucide-react'
import type { QueueItem, VideoMeta } from '../../types'
import { api } from '../../lib/api'

function SortableRow({
  item,
  active,
  pick,
  remove,
}: {
  item: QueueItem
  active: boolean
  pick: () => void
  remove: () => void
}) {
  const row = useSortable({ id: item.id })
  const { transform, transition } = row
  return (
    <li
      ref={row.setNodeRef}
      style={{
        transform: transform
          ? 'translate3d(' + transform.x + 'px,' + transform.y + 'px,0)'
          : undefined,
        transition,
        zIndex: row.isDragging ? 2 : undefined,
      }}
      className="queue-row"
    >
      <button
        ref={row.setActivatorNodeRef}
        className="icon drag-grip"
        title="Reorder (Space, arrow keys)"
        aria-label={'Reorder ' + item.video.title}
        {...row.attributes}
        {...row.listeners}
      >
        <GripVertical size={16} />
      </button>
      <button
        className="queue-pick"
        aria-current={active ? 'true' : undefined}
        onClick={pick}
      >
        <img src={item.video.thumbnail} alt="" />
        <span>
          <strong>{item.video.title}</strong>
          <small>{active ? 'Now playing' : item.video.channel}</small>
        </span>
      </button>
      <button
        className="icon"
        title="Remove from queue"
        aria-label={'Remove ' + item.video.title}
        onClick={remove}
      >
        <X size={16} />
      </button>
    </li>
  )
}

export function Queue({
  items,
  current,
  activeId,
  select,
  save,
  close,
}: {
  items: QueueItem[]
  current?: VideoMeta
  activeId?: string
  select: (item: QueueItem) => void
  save: (items: QueueItem[]) => Promise<void>
  close: () => void
}) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  )
  async function persist(newItems: QueueItem[]) {
    try {
      setError('')
      await save(newItems)
    } catch (err) {
      setError(String(err))
    }
  }
  function add(video: VideoMeta) {
    return persist([...items, { id: crypto.randomUUID(), video }])
  }
  return (
    <aside className="drawer queue-drawer" aria-label="Playback queue">
      <header className="section-heading">
        <div>
          <ListVideo size={19} />
          <h2>Up next</h2>
        </div>
        <button
          className="icon"
          aria-label="Close queue"
          title="Close queue (Esc)"
          onClick={close}
        >
          <X size={19} />
        </button>
      </header>
      <form
        className="queue-add"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          try {
            await add(await api('/video?url=' + encodeURIComponent(url)))
            setUrl('')
          } catch (err) {
            setError(String(err))
          } finally {
            setBusy(false)
          }
        }}
      >
        <input
          aria-label="YouTube link for queue"
          placeholder="Paste a YouTube link"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          required
        />
        <button
          className="button"
          disabled={busy}
          aria-label="Add link to queue"
          title="Add link to queue (Enter)"
        >
          <Plus size={18} />
        </button>
      </form>
      {current && (
        <button className="text-button" onClick={() => void add(current)}>
          Add current video
        </button>
      )}
      {error && (
        <p className="message" role="alert">
          {error}
        </p>
      )}
      {!items.length && <p className="empty muted">Your queue is empty.</p>}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={({ active, over }) => {
          if (!over || active.id === over.id) return
          const from = items.findIndex((item) => item.id === active.id)
          const to = items.findIndex((item) => item.id === over.id)
          if (from >= 0 && to >= 0) void persist(arrayMove(items, from, to))
        }}
      >
        <SortableContext
          items={items.map((item) => item.id)}
          strategy={verticalListSortingStrategy}
        >
          <ol className="queue-items">
            {items.map((item) => (
              <SortableRow
                key={item.id}
                item={item}
                active={
                  activeId
                    ? item.id === activeId
                    : item.video.id === current?.id
                }
                pick={() => select(item)}
                remove={() =>
                  void persist(
                    items.filter((candidate) => candidate.id !== item.id),
                  )
                }
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
    </aside>
  )
}
