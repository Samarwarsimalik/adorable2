import React from 'react';
import {Route,Routes} from 'react-router-dom';
import {Activity,AdminLayout,AdminOrder,AdminOrders,ContentEditor,ContentList,LibraryPage,Overview,People,SettingsPage} from './admin';
import {Empty} from './ui';
export default function AdminRoutes(){
  return <AdminLayout><Routes>
    <Route index element={<Overview/>}/>
    <Route path="products" element={<ContentList/>}/><Route path="products/:id" element={<ContentEditor/>}/>
    <Route path="posts" element={<ContentList blog/>}/><Route path="posts/:id" element={<ContentEditor blog/>}/>
    <Route path="orders" element={<AdminOrders/>}/><Route path="orders/:id" element={<AdminOrder/>}/>
    <Route path="media" element={<LibraryPage/>}/><Route path="settings" element={<SettingsPage/>}/>
    <Route path="users" element={<People/>}/><Route path="activity" element={<Activity/>}/>
    <Route path="*" element={<Empty>Workspace page not found.</Empty>}/>
  </Routes></AdminLayout>;
}
