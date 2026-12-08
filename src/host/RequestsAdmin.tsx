import { Col, Crud } from './Crud'

export default function RequestsAdmin() {
  const cols: Col[] = [
    { key: 'kind', label: 'Type', type: 'select', options: ['question', 'song', 'food', 'entertainment', 'message', 'other'] },
    { key: 'body', label: 'Request' },
    { key: 'from_name', label: 'From' },
    { key: 'status', label: 'Status', type: 'select', options: ['new', 'considering', 'yes', 'no', 'done'] },
    { key: 'host_notes', label: 'Our notes', type: 'textarea' },
    { key: 'created_at', label: 'Sent', type: 'date', form: false },
  ]
  return <Crud table="guest_requests" section="requests" title="Requests & notes"
    lede="Song, food and entertainment ideas from guests, plus the notes they left with their RSVP. Guests never see each other’s requests."
    cols={cols} order={[['created_at', false]]} filterKey="kind" defaults={{ kind: 'song', status: 'new' }} pickTitle={r => r.kind} />
}
