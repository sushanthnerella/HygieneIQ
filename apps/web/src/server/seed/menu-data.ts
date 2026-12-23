/** Demo Bistro's menu. Recipe quantities are per portion in the ingredient's base unit (g, ml, pcs). */
export interface SeedIngredient { name: string; unit: 'g' | 'ml' | 'pcs'; cost: number; reorder: number; stock: number; shelf: number }
/** cost = paise per unit, shelf = days until the seeded batch expires. */
export const INGREDIENTS: SeedIngredient[] = [
  { name: 'Paneer', unit: 'g', cost: 38, reorder: 3000, stock: 9000, shelf: 2 }, { name: 'Chicken', unit: 'g', cost: 26, reorder: 5000, stock: 16000, shelf: 2 },
  { name: 'Mutton', unit: 'g', cost: 78, reorder: 2000, stock: 6000, shelf: 3 }, { name: 'Fish', unit: 'g', cost: 55, reorder: 1500, stock: 4000, shelf: 1 },
  { name: 'Prawns', unit: 'g', cost: 70, reorder: 1000, stock: 800, shelf: 2 }, { name: 'Eggs', unit: 'pcs', cost: 700, reorder: 60, stock: 180, shelf: 12 },
  { name: 'Basmati rice', unit: 'g', cost: 11, reorder: 10000, stock: 60000, shelf: 300 }, { name: 'Wheat flour', unit: 'g', cost: 4, reorder: 8000, stock: 40000, shelf: 90 },
  { name: 'Refined flour', unit: 'g', cost: 4, reorder: 6000, stock: 25000, shelf: 90 }, { name: 'Dosa batter', unit: 'g', cost: 6, reorder: 3000, stock: 9000, shelf: 2 },
  { name: 'Toor dal', unit: 'g', cost: 15, reorder: 3000, stock: 15000, shelf: 180 }, { name: 'Black urad dal', unit: 'g', cost: 13, reorder: 2000, stock: 9000, shelf: 180 },
  { name: 'Chickpeas', unit: 'g', cost: 10, reorder: 2000, stock: 8000, shelf: 200 }, { name: 'Tomatoes', unit: 'g', cost: 4, reorder: 5000, stock: 18000, shelf: 5 },
  { name: 'Onions', unit: 'g', cost: 4, reorder: 6000, stock: 30000, shelf: 20 }, { name: 'Potatoes', unit: 'g', cost: 3, reorder: 5000, stock: 22000, shelf: 25 },
  { name: 'Mixed vegetables', unit: 'g', cost: 6, reorder: 4000, stock: 12000, shelf: 4 }, { name: 'Fresh cream', unit: 'ml', cost: 24, reorder: 1500, stock: 4500, shelf: 6 },
  { name: 'Butter', unit: 'g', cost: 56, reorder: 1500, stock: 6000, shelf: 40 }, { name: 'Curd', unit: 'g', cost: 8, reorder: 3000, stock: 9000, shelf: 4 },
  { name: 'Milk', unit: 'ml', cost: 6, reorder: 6000, stock: 20000, shelf: 3 }, { name: 'Cooking oil', unit: 'ml', cost: 15, reorder: 5000, stock: 30000, shelf: 150 },
  { name: 'Garam masala', unit: 'g', cost: 80, reorder: 300, stock: 1500, shelf: 200 }, { name: 'Coffee powder', unit: 'g', cost: 70, reorder: 400, stock: 1600, shelf: 120 },
  { name: 'Sugar', unit: 'g', cost: 5, reorder: 3000, stock: 14000, shelf: 365 },
];
type Diet = 'veg' | 'nonveg' | 'egg';
export interface SeedItem {
  name: string; hi: string; te: string; desc: string; price: number; diet: Diet; art: string; spice?: number; allergens?: string[]; periods?: string[];
  variants?: [string, number, number][]; addOns?: [string, number][]; recipe: Record<string, number>;
  /** Relative popularity in the generated order history. */
  pop: number;
}
const half = (p: number): [string, number, number][] => [['Half', Math.round((p * 0.6) / 10) * 10, 0.55], ['Full', p, 1]];
export const MENU: { name: string; hi: string; te: string; items: SeedItem[] }[] = [
  { name: 'Starters', hi: 'स्टार्टर', te: 'స్టార్టర్లు', items: [
    { name: 'Paneer Tikka', hi: 'पनीर टिक्का', te: 'పనీర్ టిక్కా', desc: 'Paneer marinated in curd and spices, grilled in the tandoor.', price: 260, diet: 'veg', art: 'skewer', spice: 2, allergens: ['milk'], variants: half(260), addOns: [['Extra mint chutney', 20], ['Extra cheese', 50]], recipe: { Paneer: 150, Curd: 40, Onions: 40, 'Garam masala': 3 }, pop: 9 },
    { name: 'Chicken 65', hi: 'चिकन 65', te: 'చికెన్ 65', desc: 'Deep-fried chicken tossed with curry leaves and green chilli.', price: 290, diet: 'nonveg', art: 'bowl', spice: 3, allergens: ['egg'], variants: half(290), recipe: { Chicken: 200, 'Cooking oil': 40, Curd: 30, 'Garam masala': 4 }, pop: 10 },
    { name: 'Tandoori Chicken', hi: 'तंदूरी चिकन', te: 'తందూరి చికెన్', desc: 'Chicken on the bone, roasted in the clay oven with lemon and chaat masala.', price: 420, diet: 'nonveg', art: 'skewer', spice: 2, allergens: ['milk'], variants: half(420), recipe: { Chicken: 450, Curd: 60, 'Garam masala': 6 }, pop: 5 },
    { name: 'Gobi Manchurian', hi: 'गोभी मंचूरियन', te: 'గోబీ మంచూరియా', desc: 'Crisp cauliflower in a garlic and soy sauce.', price: 210, diet: 'veg', art: 'bowl', spice: 2, allergens: ['gluten', 'soy'], recipe: { 'Mixed vegetables': 220, 'Refined flour': 50, 'Cooking oil': 40 }, pop: 6 },
    { name: 'Apollo Fish', hi: 'अपोलो फिश', te: 'అపోలో ఫిష్', desc: 'Hyderabad-style fried fish with green chilli and curry leaves.', price: 340, diet: 'nonveg', art: 'bowl', spice: 3, allergens: ['fish', 'gluten'], recipe: { Fish: 200, 'Refined flour': 40, 'Cooking oil': 40 }, pop: 3 },
    { name: 'Masala Papad', hi: 'मसाला पापड़', te: 'మసాలా పాపడ్', desc: 'Roasted papad topped with onion, tomato and lemon.', price: 60, diet: 'veg', art: 'bread', spice: 1, recipe: { Onions: 30, Tomatoes: 30 }, pop: 5 },
  ] },
  { name: 'South Indian', hi: 'दक्षिण भारतीय', te: 'దక్షిణ భారత వంటకాలు', items: [
    { name: 'Masala Dosa', hi: 'मसाला डोसा', te: 'మసాలా దోశ', desc: 'Crisp dosa filled with spiced potato, served with sambar and chutney.', price: 120, diet: 'veg', art: 'dosa', spice: 1, addOns: [['Extra sambar', 20], ['Ghee roast', 30]], recipe: { 'Dosa batter': 150, Potatoes: 100, Onions: 30, 'Cooking oil': 10 }, pop: 8 },
    { name: 'Plain Dosa', hi: 'सादा डोसा', te: 'ప్లెయిన్ దోశ', desc: 'Thin, crisp dosa with sambar and two chutneys.', price: 90, diet: 'veg', art: 'dosa', recipe: { 'Dosa batter': 150, 'Cooking oil': 10 }, pop: 4 },
    { name: 'Egg Dosa', hi: 'अंडा डोसा', te: 'ఎగ్ దోశ', desc: 'Dosa with a spread egg, onion and pepper.', price: 130, diet: 'egg', art: 'dosa', spice: 1, allergens: ['egg'], recipe: { 'Dosa batter': 150, Eggs: 1, Onions: 20 }, pop: 3 },
    { name: 'Idli Sambar', hi: 'इडली सांभर', te: 'ఇడ్లీ సాంబార్', desc: 'Three steamed idlis with hot sambar.', price: 80, diet: 'veg', art: 'sweet', periods: ['breakfast', 'lunch'], recipe: { 'Dosa batter': 140, 'Toor dal': 30 }, pop: 5 },
    { name: 'Medu Vada', hi: 'मेदु वड़ा', te: 'మెదు వడ', desc: 'Two crisp urad dal vadas with coconut chutney.', price: 90, diet: 'veg', art: 'sweet', spice: 1, periods: ['breakfast', 'lunch'], recipe: { 'Black urad dal': 80, 'Cooking oil': 30 }, pop: 3 },
    { name: 'Upma', hi: 'उपमा', te: 'ఉప్మా', desc: 'Soft semolina cooked with vegetables and curry leaves.', price: 80, diet: 'veg', art: 'rice', allergens: ['gluten'], periods: ['breakfast'], recipe: { 'Wheat flour': 80, 'Mixed vegetables': 40, 'Cooking oil': 10 }, pop: 2 },
  ] },
  { name: 'Curries', hi: 'करी', te: 'కూరలు', items: [
    { name: 'Paneer Butter Masala', hi: 'पनीर बटर मसाला', te: 'పనీర్ బటర్ మసాలా', desc: 'Paneer in a smooth tomato, butter and cream gravy.', price: 280, diet: 'veg', art: 'bowl', spice: 1, allergens: ['milk', 'nuts'], variants: half(280), recipe: { Paneer: 140, Tomatoes: 150, Butter: 25, 'Fresh cream': 30, 'Garam masala': 3 }, pop: 10 },
    { name: 'Kadai Paneer', hi: 'कड़ाही पनीर', te: 'కడాయి పనీర్', desc: 'Paneer with capsicum, onion and freshly ground masala.', price: 270, diet: 'veg', art: 'bowl', spice: 2, allergens: ['milk'], recipe: { Paneer: 140, 'Mixed vegetables': 80, Tomatoes: 100, 'Cooking oil': 15 }, pop: 4 },
    { name: 'Dal Tadka', hi: 'दाल तड़का', te: 'దాల్ తడ్కా', desc: 'Yellow dal finished with ghee, cumin and garlic.', price: 180, diet: 'veg', art: 'bowl', spice: 1, recipe: { 'Toor dal': 90, Onions: 30, Tomatoes: 40, Butter: 8 }, pop: 7 },
    { name: 'Dal Makhani', hi: 'दाल मखनी', te: 'దాల్ మఖనీ', desc: 'Black dal simmered overnight with butter and cream.', price: 230, diet: 'veg', art: 'bowl', spice: 1, allergens: ['milk'], recipe: { 'Black urad dal': 90, Butter: 20, 'Fresh cream': 25, Tomatoes: 60 }, pop: 5 },
    { name: 'Chana Masala', hi: 'चना मसाला', te: 'చనా మసాలా', desc: 'Chickpeas in a tangy onion and tomato gravy.', price: 190, diet: 'veg', art: 'bowl', spice: 2, recipe: { Chickpeas: 100, Onions: 50, Tomatoes: 60, 'Garam masala': 3 }, pop: 3 },
    { name: 'Mixed Vegetable Curry', hi: 'मिक्स वेज', te: 'మిక్స్డ్ వెజ్ కర్రీ', desc: 'Seasonal vegetables in a light masala.', price: 200, diet: 'veg', art: 'bowl', spice: 1, recipe: { 'Mixed vegetables': 220, Tomatoes: 60, 'Cooking oil': 15 }, pop: 3 },
    { name: 'Butter Chicken', hi: 'बटर चिकन', te: 'బటర్ చికెన్', desc: 'Tandoori chicken in a mild tomato and butter gravy.', price: 340, diet: 'nonveg', art: 'bowl', spice: 1, allergens: ['milk', 'nuts'], variants: half(340), recipe: { Chicken: 220, Tomatoes: 150, Butter: 30, 'Fresh cream': 35 }, pop: 9 },
    { name: 'Andhra Chicken Curry', hi: 'आंध्रा चिकन करी', te: 'ఆంధ్ర కోడి కూర', desc: 'Country-style chicken curry, hot with Guntur chilli.', price: 310, diet: 'nonveg', art: 'bowl', spice: 3, recipe: { Chicken: 230, Onions: 80, Tomatoes: 60, 'Cooking oil': 25, 'Garam masala': 5 }, pop: 6 },
    { name: 'Mutton Rogan Josh', hi: 'मटन रोगन जोश', te: 'మటన్ రోగన్ జోష్', desc: 'Slow-cooked mutton in a Kashmiri chilli gravy.', price: 420, diet: 'nonveg', art: 'bowl', spice: 2, allergens: ['milk'], recipe: { Mutton: 220, Curd: 50, Onions: 60, 'Garam masala': 6 }, pop: 3 },
    { name: 'Prawn Curry', hi: 'झींगा करी', te: 'రొయ్యల కూర', desc: 'Prawns in a coconut and tamarind gravy.', price: 390, diet: 'nonveg', art: 'bowl', spice: 2, allergens: ['shellfish'], recipe: { Prawns: 180, Onions: 60, Tomatoes: 60, 'Cooking oil': 20 }, pop: 2 },
  ] },
  { name: 'Biryani and Rice', hi: 'बिरयानी और चावल', te: 'బిర్యానీ మరియు రైస్', items: [
    { name: 'Chicken Dum Biryani', hi: 'चिकन दम बिरयानी', te: 'చికెన్ దమ్ బిర్యానీ', desc: 'Hyderabadi dum biryani with saffron rice, raita and salan.', price: 320, diet: 'nonveg', art: 'rice', spice: 2, allergens: ['milk'], variants: [['Single', 320, 1], ['Family pack', 780, 2.6]], addOns: [['Boiled egg', 20], ['Extra raita', 30]], recipe: { 'Basmati rice': 180, Chicken: 220, Curd: 50, Onions: 60, 'Garam masala': 5 }, pop: 14 },
    { name: 'Mutton Biryani', hi: 'मटन बिरयानी', te: 'మటన్ బిర్యానీ', desc: 'Tender mutton layered with long-grain rice.', price: 420, diet: 'nonveg', art: 'rice', spice: 2, allergens: ['milk'], recipe: { 'Basmati rice': 180, Mutton: 220, Curd: 50, Onions: 60, 'Garam masala': 6 }, pop: 5 },
    { name: 'Veg Dum Biryani', hi: 'वेज दम बिरयानी', te: 'వెజ్ దమ్ బిర్యానీ', desc: 'Vegetables and paneer layered with saffron rice.', price: 240, diet: 'veg', art: 'rice', spice: 2, allergens: ['milk'], recipe: { 'Basmati rice': 180, 'Mixed vegetables': 150, Paneer: 30, Curd: 40 }, pop: 5 },
    { name: 'Egg Fried Rice', hi: 'एग फ्राइड राइस', te: 'ఎగ్ ఫ్రైడ్ రైస్', desc: 'Wok-tossed rice with egg, spring onion and soy.', price: 200, diet: 'egg', art: 'rice', allergens: ['egg', 'soy'], recipe: { 'Basmati rice': 180, Eggs: 2, 'Mixed vegetables': 50, 'Cooking oil': 15 }, pop: 4 },
    { name: 'Curd Rice', hi: 'दही चावल', te: 'పెరుగు అన్నం', desc: 'Cool curd rice with mustard seeds and pomegranate.', price: 120, diet: 'veg', art: 'rice', allergens: ['milk', 'mustard'], recipe: { 'Basmati rice': 130, Curd: 150 }, pop: 3 },
    { name: 'Jeera Rice', hi: 'जीरा राइस', te: 'జీరా రైస్', desc: 'Basmati rice tempered with cumin and ghee.', price: 140, diet: 'veg', art: 'rice', recipe: { 'Basmati rice': 180, Butter: 8 }, pop: 5 },
  ] },
  { name: 'Breads', hi: 'रोटी और नान', te: 'రొట్టెలు', items: [
    { name: 'Butter Naan', hi: 'बटर नान', te: 'బటర్ నాన్', desc: 'Soft tandoor bread brushed with butter.', price: 50, diet: 'veg', art: 'bread', allergens: ['gluten', 'milk'], recipe: { 'Refined flour': 90, Butter: 8, Curd: 10 }, pop: 14 },
    { name: 'Garlic Naan', hi: 'गार्लिक नान', te: 'గార్లిక్ నాన్', desc: 'Naan with garlic and coriander.', price: 65, diet: 'veg', art: 'bread', allergens: ['gluten', 'milk'], recipe: { 'Refined flour': 90, Butter: 10, Curd: 10 }, pop: 8 },
    { name: 'Tandoori Roti', hi: 'तंदूरी रोटी', te: 'తందూరి రోటీ', desc: 'Whole-wheat bread from the clay oven.', price: 30, diet: 'veg', art: 'bread', allergens: ['gluten'], recipe: { 'Wheat flour': 80 }, pop: 10 },
    { name: 'Lachha Paratha', hi: 'लच्छा पराठा', te: 'లచ్ఛా పరాఠా', desc: 'Layered, flaky whole-wheat paratha.', price: 60, diet: 'veg', art: 'bread', allergens: ['gluten'], recipe: { 'Wheat flour': 100, Butter: 12 }, pop: 3 },
  ] },
  { name: 'Desserts', hi: 'मिठाई', te: 'డెజర్ట్స్', items: [
    { name: 'Gulab Jamun', hi: 'गुलाब जामुन', te: 'గులాబ్ జామూన్', desc: 'Two warm milk dumplings in rose syrup.', price: 90, diet: 'veg', art: 'sweet', allergens: ['milk', 'gluten'], addOns: [['Vanilla ice cream', 50]], recipe: { Milk: 100, 'Refined flour': 20, Sugar: 60 }, pop: 6 },
    { name: 'Double Ka Meetha', hi: 'डबल का मीठा', te: 'డబుల్ కా మీఠా', desc: 'Hyderabadi bread pudding with saffron milk and nuts.', price: 120, diet: 'veg', art: 'sweet', allergens: ['milk', 'gluten', 'nuts'], recipe: { Milk: 150, 'Fresh cream': 30, Sugar: 40 }, pop: 3 },
    { name: 'Kulfi', hi: 'कुल्फी', te: 'కుల్ఫీ', desc: 'Slow-reduced milk frozen with pistachio.', price: 80, diet: 'veg', art: 'sweet', allergens: ['milk', 'nuts'], recipe: { Milk: 180, Sugar: 25 }, pop: 3 },
  ] },
  { name: 'Drinks', hi: 'पेय', te: 'పానీయాలు', items: [
    { name: 'Filter Coffee', hi: 'फिल्टर कॉफी', te: 'ఫిల్టర్ కాఫీ', desc: 'Strong South Indian decoction with hot milk.', price: 50, diet: 'veg', art: 'glass', allergens: ['milk'], recipe: { 'Coffee powder': 12, Milk: 120, Sugar: 8 }, pop: 8 },
    { name: 'Masala Chai', hi: 'मसाला चाय', te: 'మసాలా చాయ్', desc: 'Tea boiled with milk, ginger and cardamom.', price: 40, diet: 'veg', art: 'glass', allergens: ['milk'], recipe: { Milk: 100, Sugar: 8 }, pop: 6 },
    { name: 'Sweet Lassi', hi: 'मीठी लस्सी', te: 'స్వీట్ లస్సీ', desc: 'Thick churned curd, lightly sweetened.', price: 90, diet: 'veg', art: 'glass', allergens: ['milk'], recipe: { Curd: 200, Sugar: 20 }, pop: 6 },
    { name: 'Buttermilk', hi: 'छाछ', te: 'మజ్జిగ', desc: 'Spiced buttermilk with ginger and curry leaves.', price: 50, diet: 'veg', art: 'glass', allergens: ['milk'], recipe: { Curd: 80 }, pop: 5 },
    { name: 'Fresh Lime Soda', hi: 'नींबू सोडा', te: 'లైమ్ సోడా', desc: 'Sweet, salted or mixed.', price: 70, diet: 'veg', art: 'glass', variants: [['Sweet', 70, 1], ['Salted', 70, 1]], recipe: { Sugar: 20 }, pop: 5 },
  ] },
];
