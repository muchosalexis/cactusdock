import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, type Job } from '../api';
import { Modal, Spinner } from './ui';

interface Props {
  job: Job;
  title: string;
  onClose: () => void;
  onDone?: (job: Job) => void;
  renderResult?: (job: Job) => ReactNode;
}

/** Polls a background job and shows its progress + log until it finishes. */
export function JobProgress({ job: initial, title, onClose, onDone, renderResult }: Props) {
  const [job, setJob] = useState<Job>(initial);
  const logRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef(false);

  useEffect(() => {
    if (job.status !== 'running') {
      if (!doneRef.current) {
        doneRef.current = true;
        onDone?.(job);
      }
      return;
    }
    const t = setTimeout(async () => {
      try {
        setJob(await api.job(job.id));
      } catch {
        setJob((j) => ({ ...j, status: 'failed', error: 'Lost contact with the job' }));
      }
    }, 800);
    return () => clearTimeout(t);
  }, [job, onDone]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [job.log.length]);

  const finished = job.status !== 'running';

  return (
    <Modal
      title={title}
      onClose={() => finished && onClose()}
      footer={<button className="btn btn-primary" disabled={!finished} onClick={onClose}>{finished ? 'Close' : <><Spinner /> Working…</>}</button>}
    >
      <div className="row between" style={{ marginBottom: 8, fontSize: 12 }}>
        <span className={job.status === 'failed' ? 'muted' : ''} style={job.status === 'failed' ? { color: 'var(--err)' } : undefined}>
          {job.status === 'running' ? 'In progress' : job.status === 'done' ? 'Completed' : 'Failed'}
        </span>
        <span className="muted mono">{job.progress}%</span>
      </div>
      <div className="bar" style={{ marginTop: 0, marginBottom: 14 }}>
        <i style={{ width: `${job.progress}%`, background: job.status === 'failed' ? 'var(--err)' : job.status === 'done' ? 'var(--ok)' : 'var(--text-2)' }} />
      </div>
      <div className="joblog" ref={logRef}>
        {job.log.length === 0 && <div className="line info">Starting…</div>}
        {job.log.map((l, i) => <div key={i} className={`line ${l.level === 'error' ? 'err' : l.level}`}>{l.text}</div>)}
      </div>
      {job.status === 'failed' && job.error && <div className="alert err mt">{job.error}</div>}
      {job.status === 'done' && renderResult?.(job)}
    </Modal>
  );
}
