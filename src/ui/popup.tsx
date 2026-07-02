import { createRoot } from 'react-dom/client'
import { SearchApp } from './search/SearchApp'

createRoot(document.getElementById('root')!).render(<SearchApp variant="popup" />)
