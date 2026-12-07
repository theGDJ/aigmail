import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import OutlookPane from './outlook/OutlookPane.jsx';
import OutlookAuth from './outlook/OutlookAuth.jsx';
import './index.css';

const isOutlook = window.location.pathname === '/outlook';
const isDialog = window.location.pathname === '/outlook-auth' || sessionStorage.getItem('outlook-auth-dialog') === '1';
createRoot(document.getElementById('root')).render(
  isOutlook ? <OutlookPane /> : isDialog ? <OutlookAuth /> : <StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>,
);
