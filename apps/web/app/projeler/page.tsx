import { Suspense } from 'react'
import { ProjectsApp } from '@/components/studio/projects-app'

export const metadata = { title: 'Projeler · Setüstü Studio' }

export default function ProjectsPage() {
  return <Suspense><ProjectsApp /></Suspense>
}
