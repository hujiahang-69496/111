import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import './globals.css'

export const metadata: Metadata = {
  title: '案轴 CaseAxis · 律师工作台',
  description: '律所内部的诉讼证据管理、案件分析与团队协作工作台。虚构案例，仅供界面体验。',
  icons: { icon: '/favicon.ico' },
  robots: { index: false, follow: false },
}
export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="zh-CN"><body>{children}</body></html>
}
