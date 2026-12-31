'use client'

import { Icon } from '@iconify/react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import SimpleBar from 'simplebar-react'
import 'simplebar-react/dist/simplebar.min.css'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

import { useNotifications } from '@/app/components/notifications/useNotifications'
import { notificationLook, type NotificationRecord } from '@/types/notifications'

/** "just now", "5m", "3h", "2d" - compact enough for a dropdown row. */
function timeAgo(iso: string): string {
  const seconds = Math.floor((Date.now() - new Date(iso).getTime()) / 1000)
  if (seconds < 60) return 'just now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d`
  return new Date(iso).toLocaleDateString()
}

const Notifications = () => {
  const router = useRouter()
  const { data: session } = useSession()
  const slug = session?.user?.company_slug
  const { rows, unread, isLoading, markRead, markAllRead } = useNotifications(15)

  const linkFor = (url: string | null) => {
    if (!url) return null
    if (!slug || url.startsWith(`/${slug}`)) return url
    return `/${slug}${url}`
  }

  const open = async (item: NotificationRecord) => {
    if (!item.read_at) await markRead(item.id)
    const href = linkFor(item.url)
    if (href) router.push(href)
  }

  return (
    <div className='relative group/menu px-15'>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <div className='relative'>
            <span className='relative after:absolute after:w-10 after:h-10 after:rounded-full text-foreground dark:text-muted-foreground hover:text-primary dark:hover:text-primary after:-top-1/2 hover:after:bg-lightprimary dark:hover:after:bg-lightprimary rounded-full flex justify-center items-center cursor-pointer group-hover/menu:after:bg-lightprimary group-hover/menu:text-primary'>
              <Icon icon={unread > 0 ? 'tabler:bell-ringing' : 'tabler:bell'} height={20} />
            </span>
            {unread > 0 && (
              <span className='rounded-full absolute -end-[6px] -top-[5px] flex h-4 min-w-4 items-center justify-center bg-primary px-1 text-[9px] font-bold leading-none text-white'>
                {unread > 9 ? '9+' : unread}
              </span>
            )}
          </div>
        </DropdownMenuTrigger>

        <DropdownMenuContent
          align='end'
          className='w-screen sm:w-[340px] py-6 rounded-sm border border-border'>
          {/* Header */}
          <div className='flex items-center px-6 justify-between'>
            <h3 className='mb-0 text-lg font-semibold'>Notifications</h3>
            {unread > 0 ? (
              <Badge color={'primary'}>{unread} new</Badge>
            ) : (
              <span className='text-xs text-muted-foreground'>All caught up</span>
            )}
          </div>

          {unread > 0 && (
            <div className='px-6 pt-2'>
              <button
                type='button'
                onClick={(e) => {
                  e.preventDefault()
                  void markAllRead()
                }}
                className='text-xs font-medium text-primary hover:underline'>
                Mark all as read
              </button>
            </div>
          )}

          {/* Scrollable content */}
          <SimpleBar className='max-h-80 mt-3'>
            {isLoading && rows.length === 0 && (
              <p className='px-6 py-6 text-center text-xs text-muted-foreground'>Loading...</p>
            )}

            {!isLoading && rows.length === 0 && (
              <div className='px-6 py-8 text-center'>
                <Icon
                  icon='tabler:bell-off'
                  height={28}
                  className='mx-auto mb-2 text-muted-foreground'
                />
                <p className='text-xs text-muted-foreground'>You have no notifications yet.</p>
              </div>
            )}

            {rows.map((item) => {
              const look = notificationLook(item.event_type)

              return (
                <DropdownMenuItem
                  className={`px-6 py-3 flex justify-between items-start bg-hover group/link w-full cursor-pointer ${
                    item.read_at ? '' : 'bg-lightprimary/40'
                  }`}
                  key={item.id}
                  onSelect={(e) => {
                    e.preventDefault()
                    void open(item)
                  }}>
                  <div className='flex w-full items-start gap-3'>
                    <span
                      className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full ${look.tone}`}>
                      <Icon icon={look.icon} height={18} />
                    </span>

                    <div className='min-w-0 flex-1'>
                      <div className='flex items-start justify-between gap-2'>
                        <h5
                          className={`mb-1 text-xs group-hover/link:text-primary ${
                            item.read_at ? 'font-normal' : 'font-semibold'
                          }`}>
                          {item.title}
                        </h5>
                        <span className='shrink-0 text-[10px] text-muted-foreground'>
                          {timeAgo(item.created_at)}
                        </span>
                      </div>

                      {item.body && (
                        <span className='block truncate text-xs text-muted-foreground'>
                          {item.body}
                        </span>
                      )}
                    </div>

                    {!item.read_at && (
                      <span className='mt-1 h-2 w-2 shrink-0 rounded-full bg-primary' />
                    )}
                  </div>
                </DropdownMenuItem>
              )
            })}
          </SimpleBar>

          <div className='pt-5 px-6'>
            <Button variant={'outline'} className='w-full' asChild>
              <Link href={slug ? `/${slug}/portal/notifications` : '/portal/notifications'}>
                See All Notifications
              </Link>
            </Button>
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export default Notifications
