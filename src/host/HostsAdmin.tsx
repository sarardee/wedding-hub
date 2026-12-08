import { useState } from 'react'
import { siteUrl } from '../lib/supabase'
import { Col, Crud } from './Crud'
import { SECTIONS } from './HostApp'

export default function HostsAdmin() {
  const [shown] = useState(SECTIONS.filter(s => !['overview', 'hosts'].includes(s.key)).map(s => s.key).join(', '))
  const cols: Col[] = [
    { key: 'display_name', label: 'Name' },
    { key: 'email', label: 'Email' },
    { key: 'role', label: 'Role', type: 'select', options: [
      { value: 'owner', label: 'Owner (everything, incl. access)' }, { value: 'editor', label: 'Editor (can change things)' }, { value: 'viewer', label: 'Viewer (read only)' }] },
    { key: 'sections', label: 'Sections', type: 'tags', help: `Leave blank for all. Otherwise list sections: ${shown}` },
    { key: 'active', label: 'Active', type: 'bool', help: 'Untick to remove access' },
  ]
  return <Crud table="hosts" section="hosts" title="Hosts & access"
    lede={<>Add someone’s email here, then send them to <b>{siteUrl('/host')}</b> to create their account with that same email. Owners see everything; editors and viewers see only the sections you choose (e.g. a planner might get “vendors, tasks, schedule”).</>}
    cols={cols} order={[['created_at', true]]} defaults={{ role: 'editor', active: true }} pickTitle={r => r.display_name || r.email} />
}
