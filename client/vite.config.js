import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3001',
      '/get-company': 'http://localhost:3001',
      '/get-queue': 'http://localhost:3001',
      '/set-company': 'http://localhost:3001',
      '/download-excel': 'http://localhost:3001',
      '/add-student': 'http://localhost:3001',
      '/add-bulk-students': 'http://localhost:3001',
      '/edit-student': 'http://localhost:3001',
      '/update-status': 'http://localhost:3001',
      '/update-final-status': 'http://localhost:3001',
      '/override-status': 'http://localhost:3001',
      '/remove-student': 'http://localhost:3001',
      '/reset-all': 'http://localhost:3001',
      '/socket.io': {
        target: 'http://localhost:3001',
        ws: true
      }
    }
  }
});