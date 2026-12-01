import { useEffect, useRef, useState } from 'react'
import { getJob, type Job } from './api'

export function useJob(jobId: string | null) {
  const [job, setJob] = useState<Job | null>(null)
  const [notFound, setNotFound] = useState(false)
  const timer = useRef<number | null>(null)

  useEffect(() => {
    setJob(null)
    setNotFound(false)
    if (timer.current) window.clearInterval(timer.current)
    if (!jobId) return

    let cancelled = false
    const tick = async () => {
      const res = await getJob(jobId)
      if (cancelled) return
      if (!('job_id' in res)) {
        setNotFound(true)
        if (timer.current) window.clearInterval(timer.current)
        return
      }
      setJob(res)
      if (res.state !== 'running' && timer.current) {
        window.clearInterval(timer.current)
      }
    }
    tick()
    timer.current = window.setInterval(tick, 1000)
    return () => {
      cancelled = true
      if (timer.current) window.clearInterval(timer.current)
    }
  }, [jobId])

  return { job, notFound }
}
