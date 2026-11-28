// Real category taxonomy for listings — used both server-side (validating a
// new listing's category) and client-side (labels, paired with icons in
// components/findit-app/data.js). Not seed/demo data: this is the fixed set
// of categories the marketplace organizes real listings into.
const CATEGORY_LABELS = {
  fashion: "Fashion & Clothing",
  shoesbags: "Shoes & Bags",
  jewellery: "Jewellery & Watches",
  fabrics: "Fabrics & Tailoring",
  hair: "Hair & Wigs",
  beauty: "Beauty & Skincare",
  reading: "Reading & Book Gadgets",
  tools: "Tools & Repair",
  organization: "Home Organization",
  lighting: "Lighting",
  cleaning: "Cleaning",
  kitchen: "Kitchen",
  bathroom: "Bathroom & Personal Care",
  campus: "Student & Campus",
  travel: "Travel & Everyday Carry",
  phonetech: "Phone & Everyday Tech",
  car: "Car Products",
  power: "Power & Connectivity",
  weird: "Weirdly Useful",
  plant: "Plant & Agriculture",
  desk: "Desk Setup",
  kids: "Baby & Kids",
  sports: "Sports & Fitness",
  gaming: "Gaming & Entertainment",
  furniture: "Furniture & Décor",
  food: "Food & Groceries",
  pets: "Pets",
  gifts: "Gifts & Occasions",
};

module.exports = { CATEGORY_LABELS };
