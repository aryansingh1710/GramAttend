import { useEffect, useState } from 'react';
import { Card } from '../components/ui/Card';
import { getChildAttendanceHistory, getChildAttendanceReport, getMyChildren } from '../api/parentApi';

export function ParentDashboard() {
  const [children, setChildren] = useState([]);
  const [selected, setSelected] = useState('');
  const [records, setRecords] = useState([]);
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));

  useEffect(() => {
    getMyChildren().then((items) => { setChildren(items); setSelected(items[0]?.id || ''); })
      .catch((loadError) => setError(loadError?.response?.data?.message || 'Unable to load linked children.'));
  }, []);
  useEffect(() => {
    if (!selected) { setRecords([]); setReport(null); return; }
    let active = true;
    Promise.all([getChildAttendanceHistory(selected, { month }), getChildAttendanceReport(selected, { month })])
      .then(([history, summary]) => { if (active) { setRecords(history.records || []); setReport(summary.report || null); setError(''); } })
      .catch((loadError) => { if (active) setError(loadError?.response?.data?.message || 'Unable to load attendance.'); });
    return () => { active = false; };
  }, [selected, month]);

  return <div className="space-y-5">
    <Card title="My children" subtitle="Read-only attendance for students linked by your school administrator.">
      {error && <p role="alert" className="mb-3 text-sm text-error">{error}</p>}
      {children.length > 0 ? <label className="block max-w-sm text-sm">Child
        <select className="mt-1 w-full rounded-lg border border-outline-variant bg-surface px-3 py-2" value={selected} onChange={(event) => setSelected(event.target.value)}>
          {children.map((child) => <option key={child.id} value={child.id}>{child.name} · {child.className} {child.section}</option>)}
        </select></label> : !error && <p className="text-sm text-on-surface-variant">No students are linked to this account yet.</p>}
    </Card>
    {selected && <>
      <Card title="Attendance summary" subtitle="Choose a month to review recorded attendance.">
        <label className="text-sm">Month <input className="ml-2 rounded-lg border border-outline-variant px-3 py-2" type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label>
        {report && <p className="mt-4 text-sm">Present: <strong>{report.present}</strong> · Absent: <strong>{report.absent}</strong> · Attendance: <strong>{report.rate}%</strong></p>}
      </Card>
      <Card title="Attendance history">
        {records.length ? <ul className="divide-y divide-outline-variant">{records.map((item, index) => <li key={`${item.date}-${index}`} className="flex justify-between py-3 text-sm"><span>{item.date}</span><strong>{item.status}</strong></li>)}</ul> : <p className="text-sm text-on-surface-variant">No attendance records for this month.</p>}
      </Card>
    </>}
  </div>;
}
