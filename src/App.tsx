import React, { useState, useEffect, useMemo, Component, useRef, useCallback } from 'react';
import { 
  APIProvider, 
  Map, 
  AdvancedMarker, 
  Pin, 
  InfoWindow,
  useMap
} from '@vis.gl/react-google-maps';
import { MarkerClusterer } from '@googlemaps/markerclusterer';
import type { Marker } from '@googlemaps/markerclusterer';
import { 
  collection, 
  onSnapshot, 
  query, 
  addDoc, 
  updateDoc, 
  deleteDoc,
  where,
  doc, 
  Timestamp,
  getDocFromServer,
  getDocs
} from 'firebase/firestore';
import { 
  signInWithPopup, 
  GoogleAuthProvider, 
  onAuthStateChanged, 
  signOut,
  User
} from 'firebase/auth';
import { db, auth } from './firebase';
import { 
  Fuel, 
  MapPin, 
  Search, 
  Plus, 
  LogOut, 
  LogIn, 
  AlertCircle, 
  CheckCircle2, 
  XCircle,
  Navigation,
  History,
  AlertTriangle,
  Bell,
  BellOff,
  User as UserIcon,
  Phone,
  Mail,
  Shield,
  MessageCircle,
  Save,
  X
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// --- Error Handling ---
enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// --- Error Boundary ---
interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: any;
}

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }

  render() {
    if (this.state.hasError) {
      let errorMessage = "Ocorreu um erro inesperado.";
      try {
        const parsed = JSON.parse(this.state.error.message);
        if (parsed.error && parsed.error.includes("insufficient permissions")) {
          errorMessage = "Você não tem permissão para realizar esta ação. Por favor, faça login.";
        }
      } catch (e) {
        // Not a JSON error
      }

      return (
        <div className="min-h-screen bg-dark-bg flex items-center justify-center p-4">
          <div className="bg-dark-card p-8 rounded-2xl border border-red-500/50 shadow-[0_0_30px_rgba(239,68,68,0.2)] max-w-md text-center">
            <AlertTriangle className="mx-auto text-red-500 mb-4" size={48} />
            <h2 className="text-xl font-bold text-gray-100 mb-2">Ops! Algo deu errado</h2>
            <p className="text-gray-400 mb-6">{errorMessage}</p>
            <button 
              onClick={() => window.location.reload()}
              className="px-6 py-2 bg-red-500 text-white rounded-lg font-bold hover:bg-red-600 transition-all"
            >
              Recarregar App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// --- Types ---
interface FuelInfo {
  price: number;
  available: boolean;
  pumps: number;
}

interface GasStation {
  id: string;
  name: string;
  address: string;
  location: { lat: number; lng: number };
  fuels: {
    gasoline?: FuelInfo;
    diesel?: FuelInfo;
    gas?: FuelInfo;
    kerosene?: FuelInfo;
  };
  status?: 'pending' | 'active';
  transactionId?: string;
  brand?: string;
  logoUrl?: string;
  services?: string[];
  updatedBy?: string;
  updatedAt?: any;
}

const STATION_SERVICES = [
  'Lubrificantes',
  'Loja de Conveniência',
  'Lavagem',
  'Serviços',
  'Takeaway'
];

const BRANDS = [
  { name: 'Shell', logo: 'https://upload.wikimedia.org/wikipedia/en/thumb/e/e8/Shell_logo.svg/1200px-Shell_logo.svg.png' },
  { name: 'Galp', logo: 'https://upload.wikimedia.org/wikipedia/commons/thumb/0/02/Galp_Energia_logo.svg/1200px-Galp_Energia_logo.svg.png' },
  { name: 'Petromoc', logo: 'https://www.petromoc.co.mz/images/logo.png' },
  { name: 'TotalEnergies', logo: 'https://upload.wikimedia.org/wikipedia/commons/thumb/f/f7/TotalEnergies_logo.svg/1200px-TotalEnergies_logo.svg.png' },
  { name: 'Engen', logo: 'https://upload.wikimedia.org/wikipedia/en/thumb/2/2e/Engen_Petroleum_logo.svg/1200px-Engen_Petroleum_logo.svg.png' },
  { name: 'Puma', logo: 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/4b/Puma_Energy_logo.svg/1200px-Puma_Energy_logo.svg.png' },
  { name: 'Outro', logo: 'https://cdn-icons-png.flaticon.com/512/483/483923.png' }
];

interface NotificationPreference {
  id: string;
  userId: string;
  stationId: string;
  fuelType: string;
  targetPrice?: number;
  createdAt: any;
}

// --- Components ---

const getStockStatus = (info: FuelInfo | undefined) => {
  if (!info || !info.available || info.pumps === 0) return { color: 'text-red-400', bg: 'bg-red-400/10', border: 'border-red-400/30', label: 'Sem Stock' };
  if (info.pumps < 3) return { color: 'text-yellow-400', bg: 'bg-yellow-400/10', border: 'border-yellow-400/30', label: 'Stock Baixo' };
  return { color: 'text-green-400', bg: 'bg-green-400/10', border: 'border-green-400/30', label: 'Em Stock' };
};

const StationCard = ({ station, onEdit, onNotify, isSelected, hasNotifications, isAdmin }: { station: GasStation; onEdit: (s: GasStation) => void; onNotify: (s: GasStation) => void; isSelected?: boolean; hasNotifications?: boolean; isAdmin?: boolean; key?: string }) => {
  const isPending = station.status === 'pending';

  return (
    <motion.div 
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={`p-4 rounded-xl border transition-all cursor-pointer neon-card ${
        isSelected ? 'border-neon-orange/50 shadow-[0_0_20px_rgba(255,107,0,0.2)]' : ''
      } ${isPending ? 'opacity-75 grayscale-[0.5]' : ''}`}
    >
      <div className="flex justify-between items-start mb-3">
        <div className="flex gap-3 items-start">
          {station.logoUrl && (
            <div className="w-10 h-10 rounded-lg bg-white p-1 flex items-center justify-center border border-gray-800 shadow-sm overflow-hidden shrink-0">
              <img src={station.logoUrl} alt={station.brand} className="max-w-full max-h-full object-contain" referrerPolicy="no-referrer" />
            </div>
          )}
          <div>
            <div className="flex items-center gap-2 mb-1">
              <h3 className={`font-bold ${isSelected ? 'text-neon-orange neon-text-orange' : 'text-gray-100'}`}>{station.name}</h3>
              {isPending && (
                <span className="px-2 py-0.5 bg-yellow-500/20 text-yellow-500 text-[8px] font-bold uppercase rounded border border-yellow-500/30">
                  Pendente
                </span>
              )}
            </div>
            <p className="text-xs text-gray-400 flex items-center gap-1">
              <MapPin size={12} /> {station.address}
            </p>
          </div>
        </div>
        <div className="flex gap-1">
          {!isPending && (
            <button 
              onClick={(e) => { e.stopPropagation(); onNotify(station); }}
              className={`p-2 hover:bg-gray-800 rounded-full transition-colors ${hasNotifications ? 'text-neon-orange' : 'text-gray-500 hover:text-neon-orange'}`}
              title="Alertas de Preço"
            >
              <Bell size={18} />
            </button>
          )}
          <button 
            onClick={(e) => { e.stopPropagation(); onEdit(station); }}
            className="p-2 hover:bg-gray-800 rounded-full text-gray-500 hover:text-neon-orange transition-colors"
            title="Atualizar Posto"
          >
            <Plus size={18} />
          </button>
        </div>
      </div>

      {isPending && station.transactionId && (
        <div className="mb-3 p-2 bg-gray-900/50 rounded-lg border border-gray-800 flex items-center justify-between">
          <span className="text-[9px] text-gray-500 uppercase font-bold">Transação:</span>
          <span className="text-[10px] font-mono text-neon-orange">{station.transactionId}</span>
        </div>
      )}

      <div className="grid grid-cols-3 gap-2">
        {Object.entries(station.fuels).map(([type, info]) => {
          const status = getStockStatus(info as FuelInfo);
          return (
            <div key={type} className={`${status.bg} ${status.border} p-2 rounded-lg text-center border transition-colors`}>
              <p className="text-[10px] uppercase font-bold text-gray-500">{type === 'gas' ? 'Gás' : type === 'kerosene' ? 'Petróleo' : type}</p>
              <p className={`text-sm font-bold ${info?.available ? 'text-gray-100' : 'text-gray-600 line-through'}`}>
                {info?.price.toFixed(2)} MZN/L
              </p>
              <div className="flex items-center justify-center gap-1 mt-1">
                {info?.available ? (
                  <CheckCircle2 size={10} className={status.color} />
                ) : (
                  <XCircle size={10} className={status.color} />
                )}
                <span className={`text-[9px] font-medium ${status.color}`}>{info?.pumps} bombas</span>
              </div>
            </div>
          );
        })}
      </div>

      {station.services && station.services.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1">
          {station.services.map(service => (
            <span key={service} className="px-1.5 py-0.5 bg-gray-800 text-gray-400 text-[8px] font-bold uppercase rounded border border-gray-700">
              {service}
            </span>
          ))}
        </div>
      )}
      
      {station.updatedAt && (
        <p className="text-[9px] text-gray-500 mt-3 flex items-center gap-1">
          <History size={10} /> Atualizado em {new Date(station.updatedAt.seconds * 1000).toLocaleString()}
        </p>
      )}
    </motion.div>
  );
};

const UpdateModal = ({ station, onClose, user, isAdmin }: { station: GasStation; onClose: () => void; user: User | null; isAdmin?: boolean }) => {
  const [fuels, setFuels] = useState(station.fuels);
  const [status, setStatus] = useState(station.status || 'active');
  const [brand, setBrand] = useState(station.brand || '');
  const [logoUrl, setLogoUrl] = useState(station.logoUrl || '');
  const [services, setServices] = useState<string[]>(station.services || []);
  const [loading, setLoading] = useState(false);

  const handleUpdate = async () => {
    if (!user) return;
    setLoading(true);
    const path = `stations/${station.id}`;
    try {
      const stationRef = doc(db, 'stations', station.id);
      await updateDoc(stationRef, {
        fuels,
        status,
        brand,
        logoUrl,
        services,
        updatedBy: user.uid,
        updatedAt: Timestamp.now()
      });
      onClose();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    } finally {
      setLoading(false);
    }
  };

  const toggleService = (s: string) => {
    setServices(prev => 
      prev.includes(s) ? prev.filter(item => item !== s) : [...prev, s]
    );
  };

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center z-[1000] p-4">
      <motion.div 
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="bg-dark-card rounded-2xl w-full max-w-md overflow-hidden shadow-[0_0_50px_rgba(0,0,0,0.5)] border border-gray-800 max-h-[90vh] flex flex-col"
      >
        <div className="p-6 border-b border-gray-800 flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold text-gray-100">Atualizar Posto</h2>
            <p className="text-sm text-gray-400">{station.name}</p>
          </div>
          <button 
            onClick={onClose}
            className="p-2 hover:bg-gray-800 rounded-full text-gray-500 transition-colors"
          >
            <X size={20} />
          </button>
        </div>
        
        <div className="p-6 space-y-6 overflow-y-auto flex-1 custom-scrollbar">
          {/* Brand Selection */}
          <div className="space-y-3">
            <label className="block text-[10px] uppercase font-bold text-gray-500 mb-1">Marca / Logótipo</label>
            <div className="grid grid-cols-4 gap-2">
              {BRANDS.map((b) => (
                <button
                  key={b.name}
                  onClick={() => { setBrand(b.name); setLogoUrl(b.logo); }}
                  className={`p-2 rounded-lg border transition-all flex flex-col items-center gap-1 ${
                    brand === b.name ? 'border-neon-orange bg-neon-orange/10' : 'border-gray-800 bg-gray-900 hover:border-gray-700'
                  }`}
                >
                  <img src={b.logo} alt={b.name} className="w-8 h-8 object-contain" referrerPolicy="no-referrer" />
                  <span className="text-[8px] font-bold uppercase text-gray-400">{b.name}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Services Selection */}
          <div className="space-y-3">
            <label className="block text-[10px] uppercase font-bold text-gray-500 mb-1">Serviços Disponíveis</label>
            <div className="flex flex-wrap gap-2">
              {STATION_SERVICES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => toggleService(s)}
                  className={`px-3 py-1.5 rounded-full text-[10px] font-bold uppercase transition-all border ${
                    services.includes(s) 
                      ? 'bg-neon-orange/20 border-neon-orange text-neon-orange' 
                      : 'bg-gray-900 border-gray-800 text-gray-500 hover:border-gray-700'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {isAdmin && (
            <div className="p-4 bg-gray-900/50 rounded-xl border border-gray-800 mb-4">
              <label className="block text-[10px] uppercase font-bold text-gray-500 mb-2">Estado do Posto (Admin)</label>
              <div className="flex gap-2">
                <button 
                  onClick={() => setStatus('pending')}
                  className={`flex-1 py-2 rounded-lg text-xs font-bold transition-all border ${
                    status === 'pending' 
                      ? 'bg-yellow-500/20 border-yellow-500 text-yellow-500' 
                      : 'bg-gray-800 border-gray-700 text-gray-500'
                  }`}
                >
                  Pendente
                </button>
                <button 
                  onClick={() => setStatus('active')}
                  className={`flex-1 py-2 rounded-lg text-xs font-bold transition-all border ${
                    status === 'active' 
                      ? 'bg-green-500/20 border-green-500 text-green-500' 
                      : 'bg-gray-800 border-gray-700 text-gray-500'
                  }`}
                >
                  Activo
                </button>
              </div>
            </div>
          )}

          {['gasoline', 'diesel', 'gas', 'kerosene'].map((type) => {
            const fuel = (fuels as any)[type] || { price: 0, available: false, pumps: 0 };
            return (
              <div key={type} className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold uppercase text-sm text-gray-400">{type === 'gas' ? 'Gás' : type === 'kerosene' ? 'Petróleo' : type === 'gasoline' ? 'Gasolina' : type === 'diesel' ? 'Gasóleo' : type}</span>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input 
                      type="checkbox" 
                      checked={fuel.available}
                      onChange={(e) => setFuels({ ...fuels, [type]: { ...fuel, available: e.target.checked } })}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-gray-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-neon-orange"></div>
                    <span className="ml-3 text-sm font-medium text-gray-300">{fuel.available ? 'Disponível' : 'Indisponível'}</span>
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] uppercase font-bold text-gray-500 mb-1">Preço (MZN/L)</label>
                    <input 
                      type="number" 
                      step="0.01"
                      value={fuel.price}
                      onChange={(e) => setFuels({ ...fuels, [type]: { ...fuel, price: parseFloat(e.target.value) } })}
                      className="w-full p-2 bg-gray-900 border border-gray-800 text-gray-100 rounded-lg focus:ring-2 focus:ring-neon-orange outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-bold text-gray-500 mb-1">Bombas</label>
                    <input 
                      type="number" 
                      value={fuel.pumps}
                      onChange={(e) => setFuels({ ...fuels, [type]: { ...fuel, pumps: parseInt(e.target.value) } })}
                      className="w-full p-2 bg-gray-900 border border-gray-800 text-gray-100 rounded-lg focus:ring-2 focus:ring-neon-orange outline-none"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="p-6 bg-gray-900/50 flex gap-3">
          <button 
            onClick={onClose}
            className="flex-1 py-2 px-4 border border-gray-700 rounded-lg font-medium text-gray-300 hover:bg-gray-800 transition-colors"
          >
            Cancelar
          </button>
          <button 
            onClick={handleUpdate}
            disabled={loading || !user}
            className="flex-1 py-2 px-4 neon-button-orange rounded-lg disabled:opacity-50"
          >
            {loading ? 'Salvando...' : 'Salvar Alterações'}
          </button>
        </div>
      </motion.div>
    </div>
  );
};

const AddStationModal = ({ onClose, user, initialLocation }: { onClose: () => void; user: User | null; initialLocation: { lat: number; lng: number } }) => {
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [brand, setBrand] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [services, setServices] = useState<string[]>([]);
  const [location, setLocation] = useState(initialLocation);
  const [fuels, setFuels] = useState({
    gasoline: { price: 79.88, available: true, pumps: 0 },
    diesel: { price: 79.88, available: true, pumps: 0 },
    gas: { price: 85.05, available: true, pumps: 0 },
    kerosene: { price: 71.32, available: true, pumps: 0 }
  });
  const [loading, setLoading] = useState(false);

  const refreshLocation = () => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      (err) => {
        console.error("Error refreshing location:", err);
        alert("Não foi possível atualizar sua localização.");
      }
    );
  };

  const handleAdd = async () => {
    if (!user || !name || !address || !transactionId) return;
    setLoading(true);
    const path = 'stations';
    try {
      await addDoc(collection(db, 'stations'), {
        name,
        address,
        location,
        fuels,
        status: 'pending',
        transactionId,
        brand,
        logoUrl,
        services,
        updatedBy: user.uid,
        updatedAt: Timestamp.now()
      });
      onClose();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    } finally {
      setLoading(false);
    }
  };

  const toggleService = (s: string) => {
    setServices(prev => 
      prev.includes(s) ? prev.filter(item => item !== s) : [...prev, s]
    );
  };

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center z-[1000] p-4">
      <motion.div 
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="bg-dark-card rounded-2xl w-full max-w-md overflow-hidden shadow-[0_0_50px_rgba(0,0,0,0.5)] border border-gray-800 max-h-[90vh] flex flex-col"
      >
        <div className="p-6 border-b border-gray-800 flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold text-gray-100">Novo Posto</h2>
            <div className="flex items-center gap-3 mt-1">
              <div className="flex flex-col">
                <p className="text-[10px] text-gray-500 uppercase font-bold">Localização Atual</p>
                <div className="flex items-center gap-1">
                  <MapPin size={10} className="text-neon-orange" />
                  <p className="text-[10px] text-neon-orange font-mono">{location.lat.toFixed(6)}, {location.lng.toFixed(6)}</p>
                </div>
              </div>
              <button 
                onClick={refreshLocation}
                className="p-1.5 bg-gray-800 hover:bg-gray-700 rounded-lg text-gray-400 transition-colors"
                title="Atualizar Localização"
              >
                <Navigation size={14} />
              </button>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-2 hover:bg-gray-800 rounded-full text-gray-500 transition-colors"
          >
            <X size={20} />
          </button>
        </div>
        
        <div className="p-6 space-y-6 overflow-y-auto flex-1 custom-scrollbar">
          {/* Brand Selection */}
          <div className="space-y-3">
            <label className="block text-[10px] uppercase font-bold text-gray-500 mb-1">Marca / Logótipo</label>
            <div className="grid grid-cols-4 gap-2">
              {BRANDS.map((b) => (
                <button
                  key={b.name}
                  onClick={() => { setBrand(b.name); setLogoUrl(b.logo); }}
                  className={`p-2 rounded-lg border transition-all flex flex-col items-center gap-1 ${
                    brand === b.name ? 'border-neon-orange bg-neon-orange/10' : 'border-gray-800 bg-gray-900 hover:border-gray-700'
                  }`}
                >
                  <img src={b.logo} alt={b.name} className="w-8 h-8 object-contain" referrerPolicy="no-referrer" />
                  <span className="text-[8px] font-bold uppercase text-gray-400">{b.name}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Payment Instructions */}
          <div className="p-4 bg-neon-orange/10 border border-neon-orange/30 rounded-xl">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="text-neon-orange" size={18} />
                <h3 className="text-sm font-bold text-gray-100 uppercase tracking-wider">Subscrição Inicial</h3>
              </div>
              <span className="text-lg font-black text-neon-orange neon-text-orange">3000 MT</span>
            </div>
            
            <p className="text-[10px] text-gray-500 uppercase font-bold mb-3">* Valor sem IVA</p>

            <div className="mb-4 p-3 bg-gray-900/50 rounded-lg border border-gray-800">
              <p className="text-[10px] text-neon-orange font-bold uppercase mb-2">Inclui Promoção (7 Dias Úteis):</p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                {['Lubrificantes', 'Conveniência', 'Lavagem', 'Serviços', 'Takeaway'].map(service => (
                  <div key={service} className="flex items-center gap-1.5">
                    <CheckCircle2 size={10} className="text-green-500" />
                    <span className="text-[10px] text-gray-400">{service}</span>
                  </div>
                ))}
              </div>
            </div>

            <p className="text-xs text-gray-400 mb-3">
              Efectue o pagamento via transferência para:
            </p>
            <div className="space-y-2 mb-4">
              <div className="flex justify-between items-center bg-gray-900/50 p-2 rounded-lg border border-gray-800">
                <span className="text-[10px] font-bold text-gray-500 uppercase">M-Pesa</span>
                <span className="text-sm font-mono text-neon-orange font-bold">855642998</span>
              </div>
              <div className="flex justify-between items-center bg-gray-900/50 p-2 rounded-lg border border-gray-800">
                <span className="text-[10px] font-bold text-gray-500 uppercase">E-Mola</span>
                <span className="text-sm font-mono text-neon-orange font-bold">872227757</span>
              </div>
            </div>
            
            <div className="p-3 bg-gray-900/80 rounded-lg border border-gray-800 space-y-2">
              <p className="text-[10px] text-gray-300 font-bold uppercase tracking-tight">Próximo Passo:</p>
              <p className="text-[11px] text-gray-400 leading-relaxed">
                Envie o comprovativo por <span className="text-neon-orange font-bold">Mensagem (SMS)</span> ou <span className="text-neon-orange font-bold">WhatsApp</span> para o número <span className="text-white font-bold">855642998</span>.
              </p>
              <a 
                href="https://wa.me/258855642998?text=Olá, envio o comprovativo para o registo do meu posto de combustível." 
                target="_blank" 
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 w-full py-1.5 bg-green-600/20 hover:bg-green-600/30 border border-green-600/40 rounded-md text-[10px] font-bold text-green-400 transition-all uppercase"
              >
                <MessageCircle size={14} /> Enviar via WhatsApp
              </a>
            </div>

            <p className="text-[10px] text-gray-500 mt-3 italic">
              * Aguarde que o sistema reconheça os comprovativos pendentes. O posto será validado após a confirmação.
            </p>
          </div>

          {/* Services Selection */}
          <div className="space-y-3">
            <label className="block text-[10px] uppercase font-bold text-gray-500 mb-1">Serviços Disponíveis</label>
            <div className="flex flex-wrap gap-2">
              {STATION_SERVICES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => toggleService(s)}
                  className={`px-3 py-1.5 rounded-full text-[10px] font-bold uppercase transition-all border ${
                    services.includes(s) 
                      ? 'bg-neon-orange/20 border-neon-orange text-neon-orange' 
                      : 'bg-gray-900 border-gray-800 text-gray-500 hover:border-gray-700'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-[10px] uppercase font-bold text-gray-500 mb-1">Nome do Posto</label>
              <input 
                type="text" 
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Posto Shell Central"
                className="w-full p-2 bg-gray-900 border border-gray-800 text-gray-100 rounded-lg focus:ring-2 focus:ring-neon-orange outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] uppercase font-bold text-gray-500 mb-1">Endereço</label>
              <input 
                type="text" 
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Ex: Av. Paulista, 1000"
                className="w-full p-2 bg-gray-900 border border-gray-800 text-gray-100 rounded-lg focus:ring-2 focus:ring-neon-orange outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] uppercase font-bold text-gray-500 mb-1">ID da Transação (M-Pesa/E-Mola)</label>
              <input 
                type="text" 
                value={transactionId}
                onChange={(e) => setTransactionId(e.target.value)}
                placeholder="Introduza o código da transação"
                className="w-full p-2 bg-gray-900 border border-gray-800 text-gray-100 rounded-lg focus:ring-2 focus:ring-neon-orange outline-none"
              />
            </div>
          </div>

          <div className="border-t border-gray-800 pt-4 space-y-6">
            {['gasoline', 'diesel', 'gas', 'kerosene'].map((type) => {
              const fuel = (fuels as any)[type];
              return (
                <div key={type} className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold uppercase text-sm text-gray-400">{type === 'gas' ? 'Gás' : type === 'kerosene' ? 'Petróleo' : type === 'gasoline' ? 'Gasolina' : type === 'diesel' ? 'Gasóleo' : type}</span>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input 
                        type="checkbox" 
                        checked={fuel.available}
                        onChange={(e) => setFuels({ ...fuels, [type]: { ...fuel, available: e.target.checked } })}
                        className="sr-only peer"
                      />
                      <div className="w-11 h-6 bg-gray-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-neon-orange"></div>
                      <span className="ml-3 text-sm font-medium text-gray-300">{fuel.available ? 'Disponível' : 'Indisponível'}</span>
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] uppercase font-bold text-gray-500 mb-1">Preço (MZN/L)</label>
                      <input 
                        type="number" 
                        step="0.01"
                        value={fuel.price}
                        onChange={(e) => setFuels({ ...fuels, [type]: { ...fuel, price: parseFloat(e.target.value) } })}
                        className="w-full p-2 bg-gray-900 border border-gray-800 text-gray-100 rounded-lg focus:ring-2 focus:ring-neon-orange outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] uppercase font-bold text-gray-500 mb-1">Bombas</label>
                      <input 
                        type="number" 
                        value={fuel.pumps}
                        onChange={(e) => setFuels({ ...fuels, [type]: { ...fuel, pumps: parseInt(e.target.value) } })}
                        className="w-full p-2 bg-gray-900 border border-gray-800 text-gray-100 rounded-lg focus:ring-2 focus:ring-neon-orange outline-none"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="p-6 bg-gray-900/50 flex gap-3">
          <button 
            onClick={onClose}
            className="flex-1 py-2 px-4 border border-gray-700 rounded-lg font-medium text-gray-300 hover:bg-gray-800 transition-colors"
          >
            Cancelar
          </button>
          <button 
            onClick={handleAdd}
            disabled={loading || !user || !name || !address || !transactionId}
            className="flex-1 py-2 px-4 neon-button-orange rounded-lg disabled:opacity-50"
          >
            {loading ? 'Salvando...' : 'Adicionar Posto'}
          </button>
        </div>
      </motion.div>
    </div>
  );
};

const NotificationModal = ({ station, user, onClose, existingNotifications }: { station: GasStation; user: User; onClose: () => void; existingNotifications: NotificationPreference[] }) => {
  const [loading, setLoading] = useState(false);
  const fuelTypes = Object.keys(station.fuels);
  
  // Initialize target prices from existing notifications or current station prices
  const [targetPrices, setTargetPrices] = useState<{[key: string]: string}>(() => {
    const initial: {[key: string]: string} = {};
    fuelTypes.forEach(type => {
      const existing = existingNotifications.find(n => n.fuelType === type && n.stationId === station.id);
      initial[type] = existing?.targetPrice?.toString() || station.fuels[type as keyof typeof station.fuels]?.price.toString() || '';
    });
    return initial;
  });

  const toggleNotification = async (fuelType: string) => {
    setLoading(true);
    const existing = existingNotifications.find(n => n.fuelType === fuelType && n.stationId === station.id);
    const path = 'notifications';
    const targetPrice = parseFloat(targetPrices[fuelType]);

    try {
      if (existing) {
        await deleteDoc(doc(db, 'notifications', existing.id));
      } else {
        await addDoc(collection(db, 'notifications'), {
          userId: user.uid,
          stationId: station.id,
          fuelType,
          targetPrice: isNaN(targetPrice) ? null : targetPrice,
          createdAt: Timestamp.now()
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    } finally {
      setLoading(false);
    }
  };

  const updateTargetPrice = async (fuelType: string) => {
    const existing = existingNotifications.find(n => n.fuelType === fuelType && n.stationId === station.id);
    if (!existing) return;

    setLoading(true);
    const targetPrice = parseFloat(targetPrices[fuelType]);
    try {
      await updateDoc(doc(db, 'notifications', existing.id), {
        targetPrice: isNaN(targetPrice) ? null : targetPrice,
        updatedAt: Timestamp.now()
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'notifications');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center z-[1000] p-4">
      <motion.div 
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="bg-dark-card rounded-2xl w-full max-w-md overflow-hidden shadow-[0_0_50px_rgba(0,0,0,0.5)] border border-gray-800"
      >
        <div className="p-6 border-b border-gray-800 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <Bell className="text-neon-orange" size={20} />
              <h2 className="text-xl font-bold text-gray-100">Alertas de Preço</h2>
            </div>
            <p className="text-sm text-gray-400">Receba alertas quando o preço mudar em {station.name}</p>
          </div>
          <button 
            onClick={onClose}
            className="p-2 hover:bg-gray-800 rounded-full text-gray-500 transition-colors"
          >
            <X size={20} />
          </button>
        </div>
        
        <div className="p-6 space-y-4 max-h-[60vh] overflow-y-auto">
          {fuelTypes.map((type) => {
            const fuel = station.fuels[type as keyof typeof station.fuels];
            if (!fuel) return null;
            
            const existing = existingNotifications.find(n => n.fuelType === type && n.stationId === station.id);
            const isNotified = !!existing;
            const hasChanged = isNotified && existing.targetPrice !== parseFloat(targetPrices[type]);
            
            return (
              <div key={type} className="p-4 bg-gray-900/50 rounded-xl border border-gray-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex flex-col">
                    <span className="font-bold uppercase text-sm text-gray-100">
                      {type === 'gas' ? 'Gás' : type === 'kerosene' ? 'Petróleo' : type === 'gasoline' ? 'Gasolina' : type === 'diesel' ? 'Gasóleo' : type}
                    </span>
                    <span className="text-xs text-gray-500">Preço Atual: {fuel.price.toFixed(2)} MT</span>
                  </div>
                  <div className={`px-2 py-1 rounded text-[10px] font-bold uppercase ${fuel.available ? 'bg-green-500/10 text-green-500' : 'bg-red-500/10 text-red-500'}`}>
                    {fuel.available ? 'Disponível' : 'Indisponível'}
                  </div>
                </div>

                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 text-xs font-bold">MT</span>
                    <input
                      type="number"
                      step="0.01"
                      value={targetPrices[type]}
                      onChange={(e) => setTargetPrices({ ...targetPrices, [type]: e.target.value })}
                      placeholder="Preço Alvo"
                      className="w-full pl-10 pr-3 py-2 bg-gray-800 border border-gray-700 text-gray-100 rounded-lg text-sm focus:ring-2 focus:ring-neon-orange outline-none"
                    />
                  </div>
                  
                  <button
                    disabled={loading}
                    onClick={() => toggleNotification(type)}
                    className={`flex items-center justify-center w-12 rounded-lg transition-all ${
                      isNotified 
                        ? 'bg-neon-orange text-white shadow-[0_0_15px_rgba(255,107,0,0.4)]' 
                        : 'bg-gray-800 text-gray-500 border border-gray-700 hover:border-gray-500'
                    }`}
                    title={isNotified ? 'Remover Alerta' : 'Ativar Alerta'}
                  >
                    {isNotified ? <Bell size={20} /> : <BellOff size={20} />}
                  </button>
                  
                  {hasChanged && (
                     <button
                        disabled={loading}
                        onClick={() => updateTargetPrice(type)}
                        className="flex items-center justify-center w-12 rounded-lg bg-blue-500/20 text-blue-500 border border-blue-500/50 hover:bg-blue-500/30 transition-all"
                        title="Atualizar Preço Alvo"
                     >
                        <Save size={20} />
                     </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="p-6 bg-gray-900/50">
          <button 
            onClick={onClose}
            className="w-full py-2 px-4 border border-gray-700 rounded-lg font-medium text-gray-300 hover:bg-gray-800 transition-colors"
          >
            Fechar
          </button>
        </div>
      </motion.div>
    </div>
  );
};

const MarkerWithRef = ({ station, onMarkerClick, selectedStationId, setMarkerRef }: { 
  station: GasStation; 
  onMarkerClick: (s: GasStation) => void; 
  selectedStationId?: string;
  setMarkerRef: (marker: Marker | null, key: string) => void;
}) => {
  const refCallback = useCallback((marker: Marker | null) => {
    setMarkerRef(marker, station.id);
  }, [station.id, setMarkerRef]);

  return (
    <AdvancedMarker
      position={station.location}
      ref={refCallback}
      onClick={() => onMarkerClick(station)}
    >
      {station.logoUrl ? (
        <div className={`relative transition-all ${selectedStationId === station.id ? 'scale-125 z-50' : 'scale-100'}`}>
          <div className={`w-8 h-8 rounded-full bg-white p-1 flex items-center justify-center border-2 shadow-lg overflow-hidden ${
            selectedStationId === station.id ? 'border-neon-orange' : 'border-gray-800'
          }`}>
            <img src={station.logoUrl} alt={station.brand} className="w-full h-full object-contain" referrerPolicy="no-referrer" />
          </div>
          {selectedStationId === station.id && (
            <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 bg-neon-orange rotate-45"></div>
          )}
        </div>
      ) : (
        <Pin 
          background={selectedStationId === station.id ? '#ff6b00' : '#0f0f12'} 
          borderColor={selectedStationId === station.id ? '#fff' : '#ff6b00'}
          glyphColor={selectedStationId === station.id ? '#fff' : '#ff6b00'}
        >
          <Fuel size={14} />
        </Pin>
      )}
    </AdvancedMarker>
  );
};

const Markers = ({ stations, onMarkerClick, selectedStationId }: { stations: GasStation[]; onMarkerClick: (s: GasStation) => void; selectedStationId?: string }) => {
  const map = useMap();
  const clusterer = useRef<MarkerClusterer | null>(null);
  const [markerElements, setMarkerElements] = useState<{[key: string]: Marker}>({});

  useEffect(() => {
    if (!map) return;
    if (!clusterer.current) {
      clusterer.current = new MarkerClusterer({ map });
    }
    return () => {
      if (clusterer.current) {
        clusterer.current.clearMarkers();
        clusterer.current = null;
      }
    };
  }, [map]);

  useEffect(() => {
    if (!clusterer.current) return;
    
    const timeout = setTimeout(() => {
      if (clusterer.current) {
        clusterer.current.clearMarkers();
        clusterer.current.addMarkers(Object.values(markerElements));
      }
    }, 100);
    
    return () => clearTimeout(timeout);
  }, [markerElements]);

  const setMarkerRef = useCallback((marker: Marker | null, key: string) => {
    if (marker) {
      setMarkerElements(prev => {
        if (prev[key] === marker) return prev;
        return { ...prev, [key]: marker };
      });
    } else {
      setMarkerElements(prev => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  }, []);

  return (
    <>
      {stations.map(station => (
        <MarkerWithRef
          key={station.id}
          station={station}
          onMarkerClick={onMarkerClick}
          selectedStationId={selectedStationId}
          setMarkerRef={setMarkerRef}
        />
      ))}
    </>
  );
};

const MapController = ({ userLocation, setUserLocation }: { userLocation: { lat: number; lng: number } | null, setUserLocation: (l: { lat: number; lng: number }) => void }) => {
  const map = useMap();

  const recenterMap = () => {
    if (userLocation && map) {
      map.panTo(userLocation);
      map.setZoom(15);
    } else if (!userLocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const loc = { lat: position.coords.latitude, lng: position.coords.longitude };
          setUserLocation(loc);
          if (map) {
            map.panTo(loc);
            map.setZoom(15);
          }
        },
        () => alert("Não foi possível obter sua localização.")
      );
    }
  };

  return (
    <div className="absolute bottom-24 right-6 flex flex-col gap-2">
      <button 
        onClick={recenterMap}
        className="p-4 bg-dark-card border border-gray-800 rounded-full shadow-xl text-neon-orange hover:bg-gray-800 transition-all group"
        title="Centralizar na minha localização"
      >
        <Navigation size={24} className="group-hover:scale-110 transition-transform" />
      </button>
    </div>
  );
};

const ContactModal = ({ onClose }: { onClose: () => void }) => {
  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center z-[1000] p-4">
      <motion.div 
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="bg-dark-card rounded-2xl w-full max-w-md overflow-hidden shadow-[0_0_50px_rgba(0,0,0,0.5)] border border-gray-800"
      >
        <div className="p-6 border-b border-gray-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield className="text-neon-orange" size={20} />
            <h2 className="text-xl font-bold text-gray-100">Administrador</h2>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-300 transition-colors">
            <XCircle size={24} />
          </button>
        </div>
        
        <div className="p-8 space-y-6">
          <div className="flex flex-col items-center text-center mb-4">
            <div className="w-20 h-20 bg-neon-orange/10 rounded-full flex items-center justify-center mb-4 border border-neon-orange/30">
              <UserIcon size={40} className="text-neon-orange" />
            </div>
            <h3 className="text-2xl font-bold text-gray-100">Elisio Francisco Mocumbe</h3>
            <p className="text-neon-orange text-sm font-bold uppercase tracking-widest mt-1">Gestor de Sistema</p>
          </div>

          <div className="space-y-4">
            <div className="flex items-center gap-4 p-4 bg-gray-900/50 rounded-xl border border-gray-800">
              <div className="p-2 bg-gray-800 rounded-lg text-neon-orange">
                <Mail size={18} />
              </div>
              <div className="flex flex-col">
                <span className="text-[10px] text-gray-500 uppercase font-bold">Email</span>
                <a href="mailto:marketingmozambique@gmail.com" className="text-gray-200 hover:text-neon-orange transition-colors">
                  marketingmozambique@gmail.com
                </a>
              </div>
            </div>

            <div className="flex items-center gap-4 p-4 bg-gray-900/50 rounded-xl border border-gray-800">
              <div className="p-2 bg-gray-800 rounded-lg text-neon-orange">
                <Phone size={18} />
              </div>
              <div className="flex flex-col">
                <span className="text-[10px] text-gray-500 uppercase font-bold">Contactos</span>
                <div className="flex flex-col gap-1">
                  <a href="tel:+258855642998" className="text-gray-200 hover:text-neon-orange transition-colors">855642998</a>
                  <a href="tel:+258872227757" className="text-gray-200 hover:text-neon-orange transition-colors">872227757</a>
                  <a href="tel:+258820227757" className="text-gray-200 hover:text-neon-orange transition-colors">820227757</a>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="p-6 bg-gray-900/50">
          <button 
            onClick={onClose}
            className="w-full py-3 neon-button-orange rounded-xl font-bold text-sm uppercase tracking-widest"
          >
            Entendido
          </button>
        </div>
      </motion.div>
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}

function AppContent() {
  const [stations, setStations] = useState<GasStation[]>([]);
  const [notifications, setNotifications] = useState<NotificationPreference[]>([]);
  const [selectedStation, setSelectedStation] = useState<GasStation | null>(null);
  const [editingStation, setEditingStation] = useState<GasStation | null>(null);
  const [notifyingStation, setNotifyingStation] = useState<GasStation | null>(null);
  const [isAddingStation, setIsAddingStation] = useState(false);
  const [showContact, setShowContact] = useState(false);
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBrand, setSelectedBrand] = useState<string | null>(null);
  const [mapCenter, setMapCenter] = useState({ lat: -25.9692, lng: 32.5732 }); // Default to Maputo

  const isAdmin = useMemo(() => {
    return user?.email === "marketingmozambique@gmail.com";
  }, [user]);

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (u) => setUser(u));
    
    // Test connection
    const testConnection = async () => {
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (error) {
        if (error instanceof Error && error.message.includes('the client is offline')) {
          console.error("Please check your Firebase configuration.");
        }
      }
    };
    testConnection();

    return () => {
      unsubscribeAuth();
    };
  }, []);

  useEffect(() => {
    let q;
    if (isAdmin) {
      // Admins see everything
      q = query(collection(db, 'stations'));
    } else if (user) {
      // Regular users see active stations OR their own stations
      // Note: Firestore doesn't support OR across fields easily, 
      // so for simplicity we'll fetch active stations and the user's own stations separately 
      // or just fetch all and let the rules handle it if we change them.
      // Actually, let's just fetch active stations for now to fix the error, 
      // and we can add a second listener for user's own stations if needed.
      q = query(collection(db, 'stations'), where('status', '==', 'active'));
    } else {
      // Unauthenticated users only see active stations
      q = query(collection(db, 'stations'), where('status', '==', 'active'));
    }

    const unsubscribeFirestore = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as GasStation));
      
      // If user is logged in but not admin, we might want to also fetch their pending stations
      if (user && !isAdmin) {
        const qOwn = query(collection(db, 'stations'), where('updatedBy', '==', user.uid), where('status', '==', 'pending'));
        getDocs(qOwn).then(ownSnapshot => {
          const ownData = ownSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as GasStation));
          // Merge and remove duplicates
          const merged = [...data];
          ownData.forEach(own => {
            if (!merged.find(m => m.id === own.id)) merged.push(own);
          });
          setStations(merged);
        }).catch(error => {
          console.error("Error fetching own stations:", error);
          // Still set the data from the main query
          setStations(data);
        });
      } else {
        setStations(data);
      }
      
      // Add mock data if empty AND user is authenticated
      if (data.length === 0 && auth.currentUser && isAdmin) {
        addMockData();
      }
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'stations');
    });

    return () => unsubscribeFirestore();
  }, [user, isAdmin]);

  useEffect(() => {
    if (!user) {
      setNotifications([]);
      return;
    }

    const q = query(collection(db, 'notifications'), where('userId', '==', user.uid));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as NotificationPreference));
      setNotifications(data);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'notifications');
    });

    return () => unsubscribe();
  }, [user]);

  const addMockData = async () => {
    if (!auth.currentUser) return;
    
    const mockStations = [
      {
        name: "Posto Central Maputo",
        address: "Av. 25 de Setembro, 1000",
        location: { lat: -25.9692, lng: 32.5732 },
        fuels: {
          gasoline: { price: 79.88, available: true, pumps: 8 },
          diesel: { price: 79.88, available: true, pumps: 4 },
          gas: { price: 85.05, available: true, pumps: 2 },
          kerosene: { price: 71.32, available: true, pumps: 2 }
        }
      },
      {
        name: "Petromoc Matola",
        address: "Estrada Nacional 4, KM 10",
        location: { lat: -25.9622, lng: 32.4589 },
        fuels: {
          gasoline: { price: 79.88, available: true, pumps: 12 },
          diesel: { price: 79.88, available: false, pumps: 2 },
          gas: { price: 85.05, available: true, pumps: 4 },
          kerosene: { price: 71.32, available: true, pumps: 2 }
        }
      },
      {
        name: "Galp Beira",
        address: "Av. das F.P.L.M, Beira",
        location: { lat: -19.8317, lng: 34.8367 },
        fuels: {
          gasoline: { price: 79.88, available: true, pumps: 6 },
          diesel: { price: 79.88, available: true, pumps: 2 },
          gas: { price: 85.05, available: true, pumps: 2 },
          kerosene: { price: 71.32, available: true, pumps: 2 }
        }
      }
    ];

    try {
      for (const s of mockStations) {
        await addDoc(collection(db, 'stations'), {
          ...s,
          status: 'active',
          updatedBy: auth.currentUser.uid,
          updatedAt: Timestamp.now()
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'stations');
    }
  };

  const handleLogin = async () => {
    const provider = new GoogleAuthProvider();
    try {
      await signInWithPopup(auth, provider);
    } catch (error) {
      console.error("Login error:", error);
    }
  };

  const handleLogout = () => signOut(auth);

  const filteredStations = useMemo(() => {
    return stations.filter(s => {
      const matchesSearch = s.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                           s.address.toLowerCase().includes(searchQuery.toLowerCase()) ||
                           (s.brand && s.brand.toLowerCase().includes(searchQuery.toLowerCase()));
      
      const matchesBrand = !selectedBrand || s.brand === selectedBrand;
      
      if (isAdmin) return matchesSearch && matchesBrand;
      
      // Regular users only see active stations OR their own pending stations
      return matchesSearch && matchesBrand && (s.status === 'active' || s.updatedBy === user?.uid);
    });
  }, [stations, searchQuery, selectedBrand, isAdmin, user]);

  const MAPS_API_KEY = (import.meta as any).env.VITE_GOOGLE_MAPS_API_KEY || '';

  return (
    <div className="flex h-screen bg-dark-bg font-sans text-gray-100 overflow-hidden">
      {/* --- Sidebar --- */}
      <div className="w-96 bg-dark-card border-r border-gray-800 flex flex-col shadow-2xl z-10 relative overflow-hidden">
        {/* Neon Grid Background for Sidebar */}
        <div className="absolute inset-0 opacity-[0.03] pointer-events-none" 
             style={{ backgroundImage: 'linear-gradient(var(--color-neon-orange) 1px, transparent 1px), linear-gradient(90deg, var(--color-neon-orange) 1px, transparent 1px)', backgroundSize: '20px 20px' }}></div>
        
        <div className="p-6 border-b border-gray-800 bg-dark-card/80 backdrop-blur-sm relative z-10">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2">
              <div className="bg-neon-orange p-2 rounded-lg text-white shadow-[0_0_20px_rgba(255,107,0,0.5)]">
                <Fuel size={24} />
              </div>
              <h1 className="text-xl font-black tracking-tight uppercase">Fluxo<span className="text-neon-orange neon-text-orange">Comb</span></h1>
            </div>
            {user ? (
              <button 
                onClick={handleLogout}
                className="p-2 hover:bg-gray-800 rounded-full text-gray-500 transition-colors"
                title="Sair"
              >
                <LogOut size={20} />
              </button>
            ) : (
              <button 
                onClick={handleLogin}
                className="flex items-center gap-2 text-sm font-bold text-neon-orange hover:opacity-80 transition-all neon-text-orange"
              >
                <LogIn size={20} /> Entrar
              </button>
            )}
          </div>

          <button 
            onClick={() => {
              if (!user) {
                handleLogin();
                return;
              }
              navigator.geolocation.getCurrentPosition(
                (pos) => {
                  setUserLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
                  setIsAddingStation(true);
                },
                (err) => {
                  console.error("Error getting location:", err);
                  alert("Não foi possível obter sua localização. Por favor, verifique as permissões do navegador.");
                }
              );
            }}
            className="w-full py-3 mb-4 flex items-center justify-center gap-2 bg-neon-orange text-white font-bold rounded-xl shadow-[0_0_20px_rgba(255,107,0,0.3)] hover:scale-[1.02] transition-all uppercase tracking-wider text-xs"
          >
            <MapPin size={18} />
            Adicionar Novo Posto
          </button>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" size={18} />
            <input 
              type="text" 
              placeholder="Buscar postos ou endereços..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-3 bg-gray-900 border border-gray-800 focus:border-neon-orange focus:ring-2 focus:ring-orange-500/20 rounded-xl outline-none transition-all text-sm text-gray-100"
            />
          </div>

          {/* Brand Filter */}
          <div className="mt-4 flex gap-2 overflow-x-auto pb-2 custom-scrollbar no-scrollbar">
            <button
              onClick={() => setSelectedBrand(null)}
              className={`px-3 py-1.5 rounded-full text-[10px] font-bold uppercase transition-all border shrink-0 ${
                selectedBrand === null 
                  ? 'bg-neon-orange border-neon-orange text-white shadow-[0_0_10px_rgba(255,107,0,0.3)]' 
                  : 'bg-gray-900 border-gray-800 text-gray-500 hover:border-gray-700'
              }`}
            >
              Todos
            </button>
            {BRANDS.filter(b => b.name !== 'Outro').map((b) => (
              <button
                key={b.name}
                onClick={() => setSelectedBrand(selectedBrand === b.name ? null : b.name)}
                className={`px-3 py-1.5 rounded-full text-[10px] font-bold uppercase transition-all border shrink-0 flex items-center gap-1.5 ${
                  selectedBrand === b.name 
                    ? 'bg-neon-orange border-neon-orange text-white shadow-[0_0_10px_rgba(255,107,0,0.3)]' 
                    : 'bg-gray-900 border-gray-800 text-gray-500 hover:border-gray-700'
                }`}
              >
                <img src={b.logo} alt={b.name} className="w-3 h-3 object-contain" referrerPolicy="no-referrer" />
                {b.name}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar bg-dark-bg/50">
          {filteredStations.map(station => (
            <StationCard 
              key={station.id} 
              station={station} 
              isSelected={selectedStation?.id === station.id}
              hasNotifications={notifications.some(n => n.stationId === station.id)}
              isAdmin={isAdmin}
              onEdit={(s) => {
                if (!user) {
                  handleLogin();
                } else {
                  setEditingStation(s);
                }
              }}
              onNotify={(s) => {
                if (!user) {
                  handleLogin();
                } else {
                  setNotifyingStation(s);
                }
              }}
            />
          ))}
          {filteredStations.length === 0 && (
            <div className="text-center py-12">
              <AlertCircle className="mx-auto text-gray-700 mb-2" size={48} />
              <p className="text-gray-500 font-medium">Nenhum posto encontrado</p>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-gray-800 bg-dark-card">
          <button 
            onClick={() => setShowContact(true)}
            className="w-full py-2 mb-3 flex items-center justify-center gap-2 text-[10px] text-neon-orange uppercase tracking-widest font-bold border border-neon-orange/20 rounded-lg hover:bg-neon-orange/5 transition-all"
          >
            <Shield size={12} />
            Contactar Administrador
          </button>
          <p className="text-[10px] text-gray-500 text-center uppercase tracking-widest font-bold">
            Monitoramento em Tempo Real • {stations.length} Postos
          </p>
        </div>
      </div>

      {/* --- Map Area --- */}
      <div className="flex-1 relative">
        {!MAPS_API_KEY ? (
          <div className="absolute inset-0 flex items-center justify-center bg-dark-bg p-8 text-center">
            <div className="max-w-md">
              <Navigation className="mx-auto text-neon-orange mb-4 neon-text" size={64} />
              <h2 className="text-2xl font-bold mb-2 text-gray-100">Configuração Necessária</h2>
              <p className="text-gray-400 mb-6">
                Para visualizar o mapa, você precisa configurar a chave de API do Google Maps no arquivo <code className="bg-gray-800 px-1 rounded text-neon-orange">.env</code>.
              </p>
              <div className="bg-gray-900 p-4 rounded-xl border border-gray-800 text-left text-sm font-mono text-gray-500">
                VITE_GOOGLE_MAPS_API_KEY=sua_chave_aqui
              </div>
            </div>
          </div>
        ) : (
          <APIProvider apiKey={MAPS_API_KEY} libraries={['marker', 'geometry', 'places']}>
            <Map
              defaultCenter={mapCenter}
              defaultZoom={13}
              mapId="bf51a910020fa25a"
              disableDefaultUI={true}
              className="w-full h-full"
              gestureHandling={'greedy'}
            >
              <Markers 
                stations={filteredStations} 
                onMarkerClick={setSelectedStation} 
                selectedStationId={selectedStation?.id} 
              />

              <MapController 
                userLocation={userLocation} 
                setUserLocation={setUserLocation} 
              />

              {selectedStation && (
                <InfoWindow
                  position={selectedStation.location}
                  onCloseClick={() => setSelectedStation(null)}
                >
                  <div className="p-2 min-w-[220px] bg-dark-card text-gray-100">
                    <div className="flex items-center gap-3 border-b border-gray-800 pb-2 mb-2">
                      {selectedStation.logoUrl && (
                        <div className="w-10 h-10 rounded-lg bg-white p-1 flex items-center justify-center border border-gray-800 shadow-sm overflow-hidden shrink-0">
                          <img src={selectedStation.logoUrl} alt={selectedStation.brand} className="max-w-full max-h-full object-contain" referrerPolicy="no-referrer" />
                        </div>
                      )}
                      <div>
                        <h3 className="font-bold text-gray-100 leading-tight">{selectedStation.name}</h3>
                        <p className="text-[10px] text-gray-500 uppercase font-bold">{selectedStation.brand || 'Posto Independente'}</p>
                      </div>
                    </div>
                    <div className="space-y-2">
                      {Object.entries(selectedStation.fuels).map(([type, info]) => {
                        const fuelInfo = info as FuelInfo;
                        const status = getStockStatus(fuelInfo);
                        return (
                          <div key={type} className={`flex justify-between items-center p-2 rounded-lg border ${status.bg} ${status.border}`}>
                            <div className="flex flex-col">
                              <span className="uppercase font-bold text-[10px] text-gray-500">{type === 'gas' ? 'Gás' : type === 'kerosene' ? 'Petróleo' : type}</span>
                              <span className={`text-[10px] font-medium ${status.color}`}>{status.label} ({fuelInfo.pumps} bombas)</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className={`font-bold text-sm ${fuelInfo?.available ? 'text-gray-100' : 'text-gray-600'}`}>
                                {fuelInfo?.price.toFixed(2)} MZN/L
                              </span>
                              {fuelInfo?.available ? (
                                <CheckCircle2 size={14} className={status.color} />
                              ) : (
                                <XCircle size={14} className={status.color} />
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {selectedStation.services && selectedStation.services.length > 0 && (
                      <div className="mt-3 pt-2 border-t border-gray-800 flex flex-wrap gap-1">
                        {selectedStation.services.map(service => (
                          <span key={service} className="px-1.5 py-0.5 bg-gray-800 text-gray-400 text-[8px] font-bold uppercase rounded border border-gray-700">
                            {service}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex gap-2 mt-4">
                      <button 
                        onClick={() => {
                          if (!user) handleLogin();
                          else setEditingStation(selectedStation);
                        }}
                        className="flex-1 py-2 neon-button-orange rounded-lg text-xs"
                      >
                        Atualizar Status
                      </button>
                      <button 
                        onClick={() => {
                          if (!user) handleLogin();
                          else setNotifyingStation(selectedStation);
                        }}
                        className={`p-2 rounded-lg transition-all border ${
                          notifications.some(n => n.stationId === selectedStation.id)
                            ? 'bg-neon-orange/20 border-neon-orange text-neon-orange'
                            : 'bg-gray-900 border-gray-800 text-gray-500 hover:text-neon-orange hover:border-neon-orange/50'
                        }`}
                        title="Alertas de Preço"
                      >
                        <Bell size={18} />
                      </button>
                      {isAdmin && (
                        <button 
                          onClick={async () => {
                            if (window.confirm('Tem certeza que deseja remover este posto?')) {
                              try {
                                await deleteDoc(doc(db, 'stations', selectedStation.id));
                                setSelectedStation(null);
                              } catch (error) {
                                handleFirestoreError(error, OperationType.DELETE, 'stations');
                              }
                            }
                          }}
                          className="p-2 bg-red-500/10 border border-red-500/30 text-red-500 rounded-lg hover:bg-red-500/20 transition-all"
                          title="Remover Posto"
                        >
                          <XCircle size={18} />
                        </button>
                      )}
                    </div>
                  </div>
                </InfoWindow>
              )}

              {/* Recenter Button removed from here as it's now in MapController */}
            </Map>
          </APIProvider>
        )}

        {/* --- Floating Action --- */}
        <div className="absolute bottom-8 right-8 flex flex-col gap-4">
          <button 
            className="neon-button-orange p-4 rounded-2xl flex items-center gap-2"
            onClick={() => {
              if (!user) {
                handleLogin();
                return;
              }
              navigator.geolocation.getCurrentPosition(
                (pos) => {
                  setUserLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
                  setIsAddingStation(true);
                },
                (err) => {
                  console.error("Error getting location:", err);
                  alert("Não foi possível obter sua localização. Por favor, verifique as permissões do navegador.");
                }
              );
            }}
          >
            <Plus size={24} />
            <span className="pr-2">Novo Posto</span>
          </button>
          <button 
            className="bg-dark-card p-4 rounded-2xl shadow-xl border border-gray-800 text-gray-400 hover:text-neon-orange transition-all hover:scale-105 hover:border-neon-orange/50"
            onClick={() => {
              navigator.geolocation.getCurrentPosition((pos) => {
                console.log("User location:", pos.coords);
              });
            }}
          >
            <Navigation size={24} />
          </button>
        </div>
      </div>

      {/* --- Modals --- */}
      <AnimatePresence>
        {editingStation && (
          <UpdateModal 
            station={editingStation} 
            user={user}
            isAdmin={isAdmin}
            onClose={() => setEditingStation(null)} 
          />
        )}
        {notifyingStation && user && (
          <NotificationModal
            station={notifyingStation}
            user={user}
            existingNotifications={notifications.filter(n => n.stationId === notifyingStation.id)}
            onClose={() => setNotifyingStation(null)}
          />
        )}
        {isAddingStation && userLocation && (
          <AddStationModal 
            user={user}
            initialLocation={userLocation}
            onClose={() => setIsAddingStation(false)} 
          />
        )}
        {showContact && (
          <ContactModal 
            onClose={() => setShowContact(false)} 
          />
        )}
      </AnimatePresence>

      <style>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: #1f2937;
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: #374151;
        }
        .gm-style-iw {
          background-color: #0f0f12 !important;
          color: #f3f4f6 !important;
          border-radius: 12px !important;
          padding: 0 !important;
          box-shadow: 0 0 20px rgba(0,0,0,0.5) !important;
        }
        .gm-style-iw-d {
          overflow: hidden !important;
        }
        .gm-style-iw-tc::after {
          background-color: #0f0f12 !important;
        }
      `}</style>
    </div>
  );
}
