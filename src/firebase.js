import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyCTaLmzPR4QY91jmd6QupCBiT2chF-_UoM',
  authDomain: 'moorinhousedb.firebaseapp.com',
  projectId: 'moorinhousedb',
  storageBucket: 'moorinhousedb.firebasestorage.app',
  messagingSenderId: '149421825543',
  appId: '1:149421825543:web:67466ac83d5d7a811514a2',
  measurementId: 'G-SEEGDPVPJE',
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
export const GAME_APP_ID = typeof __app_id !== 'undefined' ? __app_id : 'moorin-house';
