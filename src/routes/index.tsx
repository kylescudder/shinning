import { createFileRoute } from '@tanstack/react-router'
import { Directory } from '@/components/Directory'
export const Route = createFileRoute('/')({ component: Directory, ssr: false })
