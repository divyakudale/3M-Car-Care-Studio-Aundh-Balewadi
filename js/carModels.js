// Official Car Models – Segment List from Car_Models_Segment_de6edc02.pdf (3M Car Care Studio, Aundh-Balewadi).
// Segments: SMALL, MEDIUM, LARGE, XLARGE (displayed as Small, Medium, Large, X-Large).

export const CAR_MODELS_BY_COMPANY = {
  'Maruti Suzuki': [
    { model: 'Alto K10', segment: 'SMALL' },
    { model: 'S-Presso', segment: 'SMALL' },
    { model: 'Celerio', segment: 'MEDIUM' },
    { model: 'Wagon R', segment: 'MEDIUM' },
    { model: 'Eeco', segment: 'MEDIUM' },
    { model: 'Swift', segment: 'MEDIUM' },
    { model: 'Dzire', segment: 'MEDIUM' },
    { model: 'Baleno', segment: 'MEDIUM' },
    { model: 'Ignis', segment: 'SMALL' },
    { model: 'Brezza', segment: 'MEDIUM' },
    { model: 'S-Cross', segment: 'LARGE' },
    { model: 'Fronx', segment: 'MEDIUM' },
    { model: 'Grand Vitara', segment: 'MEDIUM' },
    { model: 'Victoris', segment: 'LARGE' },
    { model: 'Ertiga', segment: 'LARGE' },
    { model: 'XL6', segment: 'LARGE' },
    { model: 'Invicto', segment: 'LARGE' },
    { model: 'Jimny', segment: 'MEDIUM' },
    { model: 'e Vitara', segment: 'MEDIUM' },
  ],
  'Tata Motors': [
    { model: 'Tiago', segment: 'MEDIUM' },
    { model: 'Tiago EV', segment: 'MEDIUM' },
    { model: 'Tigor', segment: 'MEDIUM' },
    { model: 'Tigor EV', segment: 'MEDIUM' },
    { model: 'Altroz', segment: 'MEDIUM' },
    { model: 'Aeiris', segment: 'MEDIUM' },
    { model: 'Punch', segment: 'MEDIUM' },
    { model: 'Punch EV', segment: 'MEDIUM' },
    { model: 'Nexon', segment: 'MEDIUM' },
    { model: 'Nexon EV', segment: 'MEDIUM' },
    { model: 'Curvv', segment: 'LARGE' },
    { model: 'Curvv EV', segment: 'LARGE' },
    { model: 'Harrier', segment: 'LARGE' },
    { model: 'Harrier EV', segment: 'LARGE' },
    { model: 'Safari', segment: 'XLARGE' },
    { model: 'Sierra', segment: 'LARGE' },
    { model: 'Sierra EV', segment: 'LARGE' },
  ],
  'Mahindra': [
    { model: 'Bolero', segment: 'LARGE' },
    { model: 'Bolero Neo', segment: 'MEDIUM' },
    { model: 'Bolero Neo Plus', segment: 'MEDIUM' },
    { model: 'Thar', segment: 'MEDIUM' },
    { model: 'Thar ROXX', segment: 'LARGE' },
    { model: 'Scorpio Classic', segment: 'LARGE' },
    { model: 'Scorpio-N', segment: 'LARGE' },
    { model: 'XUV 3XO', segment: 'MEDIUM' },
    { model: 'XUV700', segment: 'XLARGE' },
    { model: 'XUV 7XO', segment: 'XLARGE' },
    { model: 'XUV 3XO EV', segment: 'MEDIUM' },
    { model: 'XUV400 EV', segment: 'MEDIUM' },
    { model: 'BE 6', segment: 'LARGE' },
    { model: 'XEV 9e', segment: 'XLARGE' },
    { model: 'XEV 9S', segment: 'XLARGE' },
    { model: 'Marazzo', segment: 'XLARGE' },
  ],
  'Hyundai': [
    { model: 'Grand i10 Nios', segment: 'MEDIUM' },
    { model: 'i20', segment: 'MEDIUM' },
    { model: 'i20 N Line', segment: 'MEDIUM' },
    { model: 'Aura', segment: 'MEDIUM' },
    { model: 'Exter', segment: 'MEDIUM' },
    { model: 'Venue', segment: 'MEDIUM' },
    { model: 'Venue N Line', segment: 'MEDIUM' },
    { model: 'Verna', segment: 'MEDIUM' },
    { model: 'Creta', segment: 'LARGE' },
    { model: 'Creta N Line', segment: 'LARGE' },
    { model: 'Alcazar', segment: 'LARGE' },
    { model: 'Tucson', segment: 'LARGE' },
    { model: 'Ioniq 5', segment: 'LARGE' },
    { model: 'Ioniq 6', segment: 'LARGE' },
    { model: 'Kona Electric', segment: 'MEDIUM' },
  ],
  'Kia': [
    { model: 'Sonet', segment: 'MEDIUM' },
    { model: 'Seltos', segment: 'LARGE' },
    { model: 'Syros', segment: 'MEDIUM' },
    { model: 'Carens', segment: 'LARGE' },
    { model: 'Carens Clavis', segment: 'LARGE' },
    { model: 'Carens Clavis EV', segment: 'LARGE' },
    { model: 'EV6', segment: 'LARGE' },
    { model: 'EV9', segment: 'XLARGE' },
    { model: 'Carnival', segment: 'XLARGE' },
    { model: 'EV3', segment: 'MEDIUM' },
  ],
  'Toyota': [
    { model: 'Glanza', segment: 'MEDIUM' },
    { model: 'Taisor', segment: 'MEDIUM' },
    { model: 'Urban Cruiser Hyryder', segment: 'MEDIUM' },
    { model: 'Innova Crysta', segment: 'XLARGE' },
    { model: 'Innova Hycross', segment: 'XLARGE' },
    { model: 'Rumion', segment: 'LARGE' },
    { model: 'Fortuner', segment: 'XLARGE' },
    { model: 'Legender', segment: 'XLARGE' },
    { model: 'Hilux', segment: 'XLARGE' },
    { model: 'Camry', segment: 'XLARGE' },
    { model: 'Vellfire', segment: 'XLARGE' },
    { model: 'Land Cruiser 300', segment: 'XLARGE' },
    { model: 'Land Cruiser Prado', segment: 'XLARGE' },
    { model: 'Urban Cruiser Ebella', segment: 'MEDIUM' },
  ],
  'Honda': [
    { model: 'Amaze', segment: 'MEDIUM' },
    { model: 'City', segment: 'MEDIUM' },
    { model: 'City e:HEV', segment: 'MEDIUM' },
    { model: 'Elevate', segment: 'LARGE' },
    { model: 'Civic', segment: 'LARGE' },
    { model: 'Accord', segment: 'LARGE' },
  ],
  'MG Motor': [
    { model: 'Comet EV', segment: 'SMALL' },
    { model: 'Windsor EV', segment: 'LARGE' },
    { model: 'ZS EV', segment: 'MEDIUM' },
    { model: 'Hector', segment: 'LARGE' },
    { model: 'Hector Plus', segment: 'XLARGE' },
    { model: 'Astor', segment: 'MEDIUM' },
    { model: 'Gloster', segment: 'XLARGE' },
    { model: 'Majestor', segment: 'XLARGE' },
    { model: 'Cyberster', segment: 'MEDIUM' },
    { model: 'M9', segment: 'XLARGE' },
  ],
  'Volkswagen': [
    { model: 'Polo', segment: 'MEDIUM' },
    { model: 'Taigun', segment: 'MEDIUM' },
    { model: 'Virtus', segment: 'MEDIUM' },
    { model: 'Tiguan', segment: 'XLARGE' },
    { model: 'T-Roc', segment: 'LARGE' },
    { model: 'Golf GTI', segment: 'MEDIUM' },
    { model: 'Tayron R-Line', segment: 'LARGE' },
  ],
  'Škoda': [
    { model: 'Kylaq', segment: 'MEDIUM' },
    { model: 'Kushaq', segment: 'MEDIUM' },
    { model: 'Karoq', segment: 'MEDIUM' },
    { model: 'Slavia', segment: 'MEDIUM' },
    { model: 'Kodiaq', segment: 'XLARGE' },
    { model: 'Octavia RS', segment: 'LARGE' },
    { model: 'Superb', segment: 'LARGE' },
  ],
  'Jeep': [
    { model: 'Compass', segment: 'LARGE' },
    { model: 'Meridian', segment: 'XLARGE' },
    { model: 'Wrangler', segment: 'LARGE' },
    { model: 'Grand Cherokee', segment: 'XLARGE' },
    { model: 'Avenger', segment: 'LARGE' },
  ],
  'Volvo': [
    { model: 'XC40', segment: 'MEDIUM' },
    { model: 'XC60', segment: 'LARGE' },
    { model: 'XC90', segment: 'XLARGE' },
    { model: 'EX30', segment: 'MEDIUM' },
    { model: 'EX40', segment: 'MEDIUM' },
    { model: 'EC40', segment: 'MEDIUM' },
    { model: 'EX90', segment: 'XLARGE' },
    { model: 'S90', segment: 'LARGE' },
  ],
  'Renault': [
    { model: 'Kwid', segment: 'MEDIUM' },
    { model: 'Triber', segment: 'MEDIUM' },
    { model: 'Kiger', segment: 'MEDIUM' },
    { model: 'Duster', segment: 'LARGE' },
    { model: 'Bigster', segment: 'LARGE' },
  ],
  'Nissan': [
    { model: 'Magnite', segment: 'MEDIUM' },
    { model: 'X-Trail', segment: 'MEDIUM' },
    { model: 'Gravite', segment: 'MEDIUM' },
    { model: 'Tekton', segment: 'MEDIUM' },
  ],
  'Citroën': [
    { model: 'C3', segment: 'SMALL' },
    { model: 'ë-C3', segment: 'SMALL' },
    { model: 'Aircross', segment: 'MEDIUM' },
    { model: 'Basalt', segment: 'MEDIUM' },
    { model: 'C5 Aircross', segment: 'LARGE' },
  ],
  'BYD': [
    { model: 'Atto 3', segment: 'MEDIUM' },
    { model: 'Seal', segment: 'LARGE' },
    { model: 'Sealion 7', segment: 'LARGE' },
    { model: 'eMAX 7', segment: 'LARGE' },
    { model: 'Seal 6', segment: 'LARGE' },
  ],
  'Mercedes-Benz': [
    { model: 'A-Class Limousine', segment: 'LARGE' },
    { model: 'C-Class', segment: 'LARGE' },
    { model: 'E-Class', segment: 'LARGE' },
    { model: 'S-Class', segment: 'XLARGE' },
    { model: 'Mercedes-Maybach S-Class', segment: 'XLARGE' },
    { model: 'EQA', segment: 'LARGE' },
    { model: 'EQB', segment: 'LARGE' },
    { model: 'EQE SUV', segment: 'LARGE' },
    { model: 'EQS', segment: 'XLARGE' },
    { model: 'EQS SUV', segment: 'XLARGE' },
    { model: 'GLA', segment: 'LARGE' },
    { model: 'GLB', segment: 'LARGE' },
    { model: 'GLC', segment: 'LARGE' },
    { model: 'GLE', segment: 'XLARGE' },
    { model: 'GLS', segment: 'XLARGE' },
    { model: 'Mercedes-Maybach GLS', segment: 'XLARGE' },
    { model: 'G-Class', segment: 'XLARGE' },
    { model: 'AMG A 45 S', segment: 'LARGE' },
    { model: 'AMG C 43', segment: 'LARGE' },
    { model: 'AMG CLE 53', segment: 'LARGE' },
    { model: 'AMG GLC 43', segment: 'LARGE' },
    { model: 'AMG GLE 53', segment: 'XLARGE' },
    { model: 'AMG G 63', segment: 'XLARGE' },
    { model: 'AMG GT 63', segment: 'LARGE' },
    { model: 'CLE Cabriolet', segment: 'LARGE' },
    { model: 'CLE Coupe', segment: 'LARGE' },
    { model: 'SL Roadster', segment: 'LARGE' },
    { model: 'AMG GT Coupe', segment: 'LARGE' },
    { model: 'V-Class', segment: 'XLARGE' },
  ],
  'BMW': [
    { model: '2 Series Gran Coupe', segment: 'LARGE' },
    { model: '3 Series Long Wheelbase', segment: 'LARGE' },
    { model: '5 Series Long Wheelbase', segment: 'LARGE' },
    { model: '7 Series', segment: 'XLARGE' },
    { model: 'i4', segment: 'LARGE' },
    { model: 'i5', segment: 'LARGE' },
    { model: 'i7', segment: 'XLARGE' },
    { model: 'Z4', segment: 'LARGE' },
    { model: 'X1', segment: 'LARGE' },
    { model: 'X3', segment: 'LARGE' },
    { model: 'X5', segment: 'XLARGE' },
    { model: 'X7', segment: 'XLARGE' },
    { model: 'XM', segment: 'XLARGE' },
    { model: 'iX1', segment: 'LARGE' },
    { model: 'iX', segment: 'XLARGE' },
    { model: 'M2', segment: 'LARGE' },
    { model: 'M340i', segment: 'LARGE' },
    { model: 'M4', segment: 'LARGE' },
    { model: 'M5', segment: 'XLARGE' },
    { model: 'M8', segment: 'LARGE' },
    { model: 'X3 M50', segment: 'LARGE' },
    { model: 'X6', segment: 'XLARGE' },
  ],
  'Audi': [
    { model: 'A4', segment: 'LARGE' },
    { model: 'A6', segment: 'LARGE' },
    { model: 'A8 L', segment: 'XLARGE' },
    { model: 'Q3', segment: 'LARGE' },
    { model: 'Q3 Sportback', segment: 'LARGE' },
    { model: 'Q5', segment: 'LARGE' },
    { model: 'Q7', segment: 'XLARGE' },
    { model: 'Q8', segment: 'XLARGE' },
    { model: 'Q8 e-tron', segment: 'XLARGE' },
    { model: 'Q8 Sportback e-tron', segment: 'XLARGE' },
    { model: 'e-tron GT', segment: 'LARGE' },
    { model: 'RS e-tron GT', segment: 'LARGE' },
    { model: 'S5 Sportback', segment: 'LARGE' },
    { model: 'RS Q8', segment: 'XLARGE' },
    { model: 'Q6 e-tron', segment: 'LARGE' },
  ],
  'Jaguar': [
    { model: 'F-Pace', segment: 'LARGE' },
    { model: 'F-Type', segment: 'LARGE' },
    { model: 'XE', segment: 'LARGE' },
    { model: 'XF', segment: 'LARGE' },
    { model: 'I-Pace', segment: 'LARGE' },
  ],
  'Lexus': [
    { model: 'ES', segment: 'XLARGE' },
    { model: 'LS', segment: 'XLARGE' },
    { model: 'LM', segment: 'XLARGE' },
    { model: 'NX', segment: 'LARGE' },
    { model: 'RX', segment: 'XLARGE' },
    { model: 'LX', segment: 'XLARGE' },
    { model: 'LC 500h', segment: 'LARGE' },
    { model: 'UX', segment: 'LARGE' },
    { model: 'LBX', segment: 'LARGE' },
  ],
  'Land Rover': [
    { model: 'Range Rover', segment: 'XLARGE' },
    { model: 'Range Rover Sport', segment: 'XLARGE' },
    { model: 'Range Rover Velar', segment: 'LARGE' },
    { model: 'Range Rover Evoque', segment: 'LARGE' },
    { model: 'Defender 90', segment: 'LARGE' },
    { model: 'Defender 110', segment: 'XLARGE' },
    { model: 'Defender 130', segment: 'XLARGE' },
    { model: 'Discovery', segment: 'XLARGE' },
    { model: 'Discovery Sport', segment: 'LARGE' },
  ],
  'Porsche': [
    { model: '911 Carrera', segment: 'LARGE' },
    { model: '911 Carrera GTS', segment: 'LARGE' },
    { model: '911 Turbo', segment: 'LARGE' },
    { model: '911 GT3', segment: 'LARGE' },
    { model: '718 Boxster', segment: 'LARGE' },
    { model: '718 Cayman', segment: 'LARGE' },
    { model: 'Macan', segment: 'LARGE' },
    { model: 'Macan Electric', segment: 'LARGE' },
    { model: 'Cayenne', segment: 'XLARGE' },
    { model: 'Cayenne Coupe', segment: 'XLARGE' },
    { model: 'Panamera', segment: 'XLARGE' },
    { model: 'Taycan', segment: 'LARGE' },
    { model: 'Taycan Cross Turismo', segment: 'LARGE' },
  ],
  'MINI': [
    { model: 'Cooper 3-Door', segment: 'SMALL' },
    { model: 'Cooper 5-Door', segment: 'SMALL' },
    { model: 'Cooper Convertible', segment: 'SMALL' },
    { model: 'Countryman', segment: 'LARGE' },
    { model: 'Countryman Electric', segment: 'LARGE' },
    { model: 'Aceman', segment: 'SMALL' },
    { model: 'John Cooper Works (JCW) Cooper', segment: 'SMALL' },
    { model: 'John Cooper Works (JCW) Countryman', segment: 'LARGE' },
  ],
};

export const CAR_COMPANIES = Object.keys(CAR_MODELS_BY_COMPANY);

const CUSTOM_CARS_STORAGE_KEY = 'studio_billing_custom_cars_v1';
const VALID_SEGMENTS = ['SMALL', 'MEDIUM', 'LARGE', 'XLARGE'];

function normalizeCustomSegment(seg) {
  const key = String(seg || 'MEDIUM').trim().toUpperCase();
  if (VALID_SEGMENTS.includes(key)) return key;
  if (key === 'HATCHBACK') return 'SMALL';
  if (key === 'SEDAN') return 'MEDIUM';
  if (key === 'SUV') return 'LARGE';
  if (key === 'LUXURY' || key === 'X-LARGE' || key === 'X LARGE') return 'XLARGE';
  return 'MEDIUM';
}

export function getCustomCarModels() {
  try {
    const raw = localStorage.getItem(CUSTOM_CARS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && typeof x.make === 'string' && x.make.trim() && typeof x.model === 'string' && x.model.trim())
      .map((x) => ({
        make: x.make.trim(),
        model: x.model.trim(),
        segment: normalizeCustomSegment(x.segment),
      }))
      .sort((a, b) => a.make.localeCompare(b.make) || a.model.localeCompare(b.model));
  } catch {
    return [];
  }
}

export function saveCustomCarModel({ make, model, segment = 'MEDIUM' }) {
  const cleanMake = String(make || '').trim();
  const cleanModel = String(model || '').trim();
  const cleanSeg = normalizeCustomSegment(segment);
  if (!cleanMake || !cleanModel) {
    return { saved: false, reason: 'Make and model are required.' };
  }

  const current = getCustomCarModels();
  const idx = current.findIndex(
    (x) => x.make.toLowerCase() === cleanMake.toLowerCase() && x.model.toLowerCase() === cleanModel.toLowerCase()
  );
  const entry = { make: cleanMake, model: cleanModel, segment: cleanSeg };
  let added = false;
  if (idx >= 0) {
    current[idx] = entry;
  } else {
    current.push(entry);
    added = true;
  }
  try {
    localStorage.setItem(CUSTOM_CARS_STORAGE_KEY, JSON.stringify(current));
  } catch {
    return { saved: false, reason: 'Browser storage unavailable.' };
  }
  return { saved: true, added, entry };
}

export function removeCustomCarModel(make, model) {
  const normMake = String(make || '').trim().toLowerCase();
  const normModel = String(model || '').trim().toLowerCase();
  const next = getCustomCarModels().filter(
    (x) => !(x.make.toLowerCase() === normMake && x.model.toLowerCase() === normModel)
  );
  try {
    localStorage.setItem(CUSTOM_CARS_STORAGE_KEY, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

export function getAllCarCompanies() {
  const seen = new Set(CAR_COMPANIES.map((c) => c.toLowerCase()));
  const extra = [];
  for (const item of getCustomCarModels()) {
    const key = item.make.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      extra.push(item.make);
    }
  }
  extra.sort((a, b) => a.localeCompare(b));
  return [...CAR_COMPANIES, ...extra];
}

export function getModelsForCompany(company) {
  if (!company) return [];
  const normCompany = company.trim().toLowerCase();
  const builtInKey = CAR_COMPANIES.find((c) => c.toLowerCase() === normCompany);
  const builtInList = builtInKey ? CAR_MODELS_BY_COMPANY[builtInKey] : [];

  const mergedMap = new Map();
  for (const item of builtInList) {
    mergedMap.set(item.model.toLowerCase(), { model: item.model, segment: item.segment });
  }
  for (const custom of getCustomCarModels()) {
    if (custom.make.toLowerCase() === normCompany) {
      mergedMap.set(custom.model.toLowerCase(), { model: custom.model, segment: custom.segment, isCustom: true });
    }
  }
  return Array.from(mergedMap.values());
}

export function lookupSegmentForCar(make, model) {
  if (!make || !model) return null;
  const normMake = make.trim().toLowerCase();
  const normModel = model.trim().toLowerCase();
  const customMatch = getCustomCarModels().find(
    (m) => m.make.toLowerCase() === normMake && m.model.toLowerCase() === normModel
  );
  if (customMatch) return customMatch.segment;

  const builtInKey = CAR_COMPANIES.find((c) => c.toLowerCase() === normMake);
  if (!builtInKey) return null;
  const match = CAR_MODELS_BY_COMPANY[builtInKey].find((m) => m.model.toLowerCase() === normModel);
  return match ? match.segment : null;
}

export function isKnownCarModel(make, model) {
  return lookupSegmentForCar(make, model) !== null;
}

// Attach <datalist> elements for company & model with auto-segment and unknown-car callbacks.
let datalistCounter = 0;
export function attachCarModelAutocomplete({ makeInput, modelInput, onSegmentDetected, onUnknownCar }) {
  datalistCounter += 1;
  const makeListId = `car-make-list-${datalistCounter}`;
  const modelListId = `car-model-list-${datalistCounter}`;

  const makeList = document.createElement('datalist');
  makeList.id = makeListId;
  const modelList = document.createElement('datalist');
  modelList.id = modelListId;

  makeInput.setAttribute('list', makeListId);
  modelInput.setAttribute('list', modelListId);

  function refreshMakes() {
    while (makeList.firstChild) makeList.removeChild(makeList.firstChild);
    for (const company of getAllCarCompanies()) {
      const opt = document.createElement('option');
      opt.value = company;
      makeList.appendChild(opt);
    }
  }

  function refreshModels() {
    while (modelList.firstChild) modelList.removeChild(modelList.firstChild);
    const list = getModelsForCompany(makeInput.value);
    for (const item of list) {
      const opt = document.createElement('option');
      opt.value = item.model;
      modelList.appendChild(opt);
    }
  }

  function checkAutoSegment() {
    const make = makeInput.value.trim();
    const model = modelInput.value.trim();
    const seg = lookupSegmentForCar(make, model);
    if (seg) {
      if (typeof onSegmentDetected === 'function') onSegmentDetected(seg);
      if (typeof onUnknownCar === 'function') onUnknownCar(false, make, model);
    } else if (typeof onUnknownCar === 'function') {
      onUnknownCar(Boolean(make && model), make, model);
    }
  }

  makeInput.addEventListener('input', () => {
    refreshModels();
    checkAutoSegment();
  });
  makeInput.addEventListener('change', () => {
    refreshModels();
    checkAutoSegment();
  });
  modelInput.addEventListener('input', checkAutoSegment);
  modelInput.addEventListener('change', checkAutoSegment);

  refreshMakes();
  refreshModels();
  return [makeList, modelList];
}
