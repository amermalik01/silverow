'use client'

import { useMemo, useState } from 'react'
import { Icon } from '@iconify/react'
import { useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'

import { Button } from '@/components/ui/button'
import { useNotifications } from '@/app/components/notifications/useNotifications'
import {
  NOTIFICATION_CATEGORIES,
  notificationLook,
  type NotificationCategory,
  type NotificationRecord,
} from '@/types/notifications'

type Filter = 'all' | 'unread' | NotificationCategory

function formatWhen(iso: string): string {
  const date = new Date(iso)
  const sameDay = new Date().toDateString() === date.toDateString()

  return sameDay
    ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleString([], {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
}

export default function NotificationCenter() {
  const router = useRouter()
  const { data: session } = useSession()
  const slug = session?.user?.company_slug
  const [filter, setFilter] = useState<Filter>('all')

  const { rows, unread, total, isLoading, markRead, markAllRead } = useNotifications(100)

  // Only offer category chips that actually have something in them.
  const availableCategories = useMemo(() => {
    const present = new Set(rows.map((row) => row.category))
    return NOTIFICATION_CATEGORIES.filter((category) => present.has(category))
  }, [rows])

  const visible = useMemo(() => {
    if (filter === 'all') return rows
    if (filter === 'unread') return rows.filter((row) => !row.read_at)
    return rows.filter((row) => row.category === filter)
  }, [rows, filter])

  const open = async (item: NotificationRecord) => {
    if (!item.read_at) await markRead(item.id)
    if (!item.url) return
    router.push(!slug || item.url.startsWith(`/${slug}`) ? item.url : `/${slug}${item.url}`)
  }

  const chip = (value: Filter, label: string, count?: number) => (
    <button
      key={value}
      type='button'
      onClick={() => setFilter(value)}
      className={`rounded-full border px-3 py-1 text-xs font-medium capitalize transition ${
        filter === value
          ? 'border-emerald-700 bg-emerald-700 text-white'
          : 'border-border bg-background text-muted-foreground hover:border-emerald-700 hover:text-emerald-800'
      }`}>
      {label}
      {typeof count === 'number' && count > 0 && (
        <span className={filter === value ? 'ms-1 text-white' : 'ms-1 text-emerald-700'}>
          {count}
        </span>
      )}
    </button>
  )

  return (
    <div className='mx-auto w-full max-w-4xl px-4 py-6'>
      <div className='mb-5 flex flex-wrap items-center justify-between gap-3'>
        <div>
          <h1 className='mb-1 text-xl font-semibold text-slate-800'>Notifications</h1>
          <p className='text-xs text-muted-foreground'>
            {total === 0
              ? 'Nothing has come in yet.'
              : `${total} in total${unread > 0 ? `, ${unread} unread` : ''}`}
          </p>
        </div>

        {unread > 0 && (
          <Button variant='outline' size='sm' onClick={() => void markAllRead()}>
            <Icon icon='tabler:checks' height={16} className='me-1' />
            Mark all as read
          </Button>
        )}
      </div>

      <div className='mb-4 flex flex-wrap gap-2'>
        {chip('all', 'All')}
        {chip('unread', 'Unread', unread)}
        {availableCategories.map((category) => chip(category, category))}
      </div>

      <div className='overflow-hidden rounded-xl border border-border bg-background'>
        {isLoading && rows.length === 0 && (
          <p className='px-5 py-10 text-center text-sm text-muted-foreground'>Loading...</p>
        )}

        {!isLoading && visible.length === 0 && (
          <div className='px-5 py-12 text-center'>
            <Icon
              icon='tabler:bell-off'
              height={34}
              className='mx-auto mb-3 text-muted-foreground'
            />
            <p className='text-sm text-muted-foreground'>
              {rows.length === 0
                ? 'You have no notifications yet.'
                : 'Nothing matches this filter.'}
            </p>
          </div>
        )}

        <ul className='divide-y divide-border'>
          {visible.map((item) => {
            const look = notificationLook(item.event_type)
            const clickable = Boolean(item.url)

            return (
              <li
                key={item.id}
                onClick={() => void open(item)}
                className={`flex items-start gap-4 px-5 py-4 transition ${
                  clickable ? 'cursor-pointer hover:bg-emerald-50/50' : ''
                } ${item.read_at ? '' : 'bg-emerald-50/30'}`}>
                <span
                  className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full ${look.tone}`}>
                  <Icon icon={look.icon} height={20} />
                </span>

                <div className='min-w-0 flex-1'>
                  <div className='flex flex-wrap items-start justify-between gap-2'>
                    <h3
                      className={`text-sm text-slate-800 ${
                        item.read_at ? 'font-normal' : 'font-semibold'
                      }`}>
                      {item.title}
                    </h3>
                    <span className='shrink-0 text-xs text-muted-foreground'>
                      {formatWhen(item.created_at)}
                    </span>
                  </div>

                  {item.body && (
                    <p className='mt-1 text-xs leading-relaxed text-muted-foreground'>
                      {item.body}
                    </p>
                  )}

                  {item.actor_name && (
                    <p className='mt-1 text-[11px] text-muted-foreground'>
                      by {item.actor_name}
                    </p>
                  )}
                </div>

                {!item.read_at && (
                  <span className='mt-2 h-2 w-2 shrink-0 rounded-full bg-emerald-700' />
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
