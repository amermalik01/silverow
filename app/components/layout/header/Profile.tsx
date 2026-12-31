'use client'

import Link from 'next/link'
import Image from 'next/image'
import { Icon } from '@iconify/react'
import * as profileData from './data'
import SimpleBar from 'simplebar-react'
import useSWR from 'swr'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { LogoutButton } from '@/components/ui/LogoutButton'
import { useSession } from 'next-auth/react'

const fetchPendingCount = async (url: string): Promise<number> => {
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) return 0
  const json: { data?: { count?: number } } = await res.json()
  return json.data?.count ?? 0
}

const Profile = () => {
  const { data: session } = useSession()
  const slug = session?.user?.company_slug
  const { data: pendingCount = 0 } = useSWR<number>(
    session?.user?.id ? '/api/me/approvals/count' : null,
    fetchPendingCount,
    { refreshInterval: 30000, revalidateOnFocus: true },
  )

  const linkFor = (url: string) => (slug ? `/${slug}${url}` : url)
  // const linkFor = (url: string) => (url === '/profile' && slug ? `/${slug}/profile` : url)

  return (
    <div className='relative group/menu ps-15 shrink-0'>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <span className='hover:text-primary hover:bg-lightprimary relative rounded-full flex justify-center items-center cursor-pointer group-hover/menu:bg-lightprimary group-hover/menu:text-primary'>
            <Image
              // src='/images/profile/user-1.jpg'
              src='/images/profile/emblem.png'
              alt='logo'
              height={35}
              width={35}
              className='rounded-full'
            />
            {pendingCount > 0 && (
              <span className='absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-700 px-1 text-[9px] font-bold text-white ring-2 ring-white'>
                {pendingCount > 9 ? '9+' : pendingCount}
              </span>
            )}
          </span>
        </DropdownMenuTrigger>

        <DropdownMenuContent
          align='end'
          className='w-screen sm:w-[220px] pb-4 pt-2 rounded-xl shadow-xl'>
          {/* className='w-screen sm:w-[200px] pb-4 pt-2 rounded-sm'> */}
          <SimpleBar>
            {profileData.profileDD.map((item, index) => {
              const isApprovals = item.url === '/portal/approvals'
              return (
                <DropdownMenuItem key={index} asChild>
                  <Link
                    href={linkFor(item.url)}
                    className='px-4 py-2.5 flex justify-between items-center group/link w-full hover:bg-emerald-50 hover:text-emerald-800'>
                    <div className='flex items-center gap-3 w-full'>
                      <Icon
                        icon={item.icon}
                        className='text-lg text-muted-foreground group-hover/link:text-emerald-700'
                      />
                      <h5 className='mb-0 flex-1 text-xs font-medium text-slate-700 group-hover/link:text-emerald-800'>
                        {item.title}
                      </h5>
                      {isApprovals && pendingCount > 0 && (
                        <span className='inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-700 px-1.5 text-[10px] font-bold text-white'>
                          {pendingCount > 99 ? '99+' : pendingCount}
                        </span>
                      )}
                    </div>
                  </Link>
                </DropdownMenuItem>
              )
            })}
          </SimpleBar>

          <DropdownMenuSeparator className='my-2' />

          <div className='px-4'>
            <LogoutButton />
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export default Profile
