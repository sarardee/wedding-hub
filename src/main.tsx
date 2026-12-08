import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import './styles.css'
import Home from './guest/Home'
import InviteCard from './guest/InviteCard'
import Portal from './guest/Portal'
import { ProposalDemo } from './guest/ProposalPolaroid'
import HostApp from './host/HostApp'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/i/:token" element={<InviteCard />} />
        <Route path="/card-demo" element={<InviteCard demo="A" />} />
        <Route path="/card-demo/party" element={<InviteCard demo="C" />} />
        <Route path="/proposal" element={<ProposalDemo />} />
        <Route path="/w/:token" element={<Portal />} />
        <Route path="/host/*" element={<HostApp />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>,
)
