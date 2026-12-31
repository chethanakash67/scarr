import {lazily} from './lazily'
export const AdminPanel=lazily(()=>import('./admin').then(m=>m.AdminPanel))
export const ProfileSettings=lazily(()=>import('./profile-editor').then(m=>m.ProfileSettings))
export const EditProfile=lazily(()=>import('./profile-editor').then(m=>m.EditProfile))
export const Snapshot=lazily(()=>import('./snapshot').then(m=>m.Snapshot))
