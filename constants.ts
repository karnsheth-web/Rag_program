
import { Document, QuickReply } from './types';

// --- HARDCODED DEFAULT DATABASE ---
// To use your own data:
// 1. Export your data from the Admin Portal (JSON).
// 2. Copy the "documents" array from that JSON.
// 3. Paste it here replacing the INITIAL_DOCUMENTS array.

export const INITIAL_DOCUMENTS: Document[] = [
  {
    id: "static_01",
    title: "Credo Planters Product Database",
    type: "Sheet",
    company: "Credo",
    content: `
model_no,type,height_in,length_in,breadth_in,color,finish,mrp,shape,image_url
CP 5.1,Round Planter,12,14,14,White,Matte,2500,Round,https://i.imgur.com/example1.jpg
CP 5.2,Round Planter,16,18,18,Black,Glossy,3200,Round,https://i.imgur.com/example2.jpg
CP 9.9,Rectangular Trough,24,36,12,Rust,Textured,5500,Rectangle,https://i.imgur.com/example3.jpg
CP 10.1,Square Planter,20,20,20,Grey,Concrete,4000,Square,https://i.imgur.com/example4.jpg
CSW 2.2,Bowl Planter,8,24,24,Terracotta,Matte,1800,Bowl,https://i.imgur.com/example5.jpg
    `,
    dateAdded: new Date().toISOString().split('T')[0]
  },
  {
    id: "static_02",
    title: "Fiberglass Material Specifications",
    type: "Text",
    company: "Credo",
    content: `
**Material Composition**:
Credo planters are manufactured using high-grade Fiber-Reinforced Polymer (FRP).
- Resin: Isophthalic UV-stabilized polyester resin.
- Reinforcement: E-Glass chopped strand mat.
- Finish: Automotive-grade PU paint for long-lasting color retention.

**Key Features**:
1. **Lightweight**: 70% lighter than concrete/stone.
2. **Durability**: Frost-proof, UV-resistant, and non-corrosive.
3. **Waterproofing**: Internal waterproof coating applied to all planters.
4. **Maintenance**: Wipe with a damp cloth; do not use abrasive scrubbers.
    `,
    dateAdded: new Date().toISOString().split('T')[0]
  },
  {
    id: "static_03",
    title: "Warranty & Return Policy",
    type: "PDF",
    company: "Credo",
    content: `
**Warranty Coverage**:
Credo offers a 2-year manufacturing warranty on all FRP planters.
- Covers: Cracking, peeling of paint, and leakage due to manufacturing defects.
- Excludes: Physical damage caused by mishandling, extreme impact, or improper drilling of drainage holes.

**Return Policy**:
- Standard items: Returnable within 7 days if unused.
- Custom colors/sizes: Non-returnable unless defective.
- Shipping damages must be reported within 24 hours of delivery with photos.
    `,
    dateAdded: new Date().toISOString().split('T')[0]
  }
];

export const INITIAL_QUICK_REPLIES: QuickReply[] = [
  {
    id: "qr_1",
    text: "Price of CP 9.9?"
  },
  {
    id: "qr_2",
    text: "What material are the planters?"
  },
  {
    id: "qr_3",
    text: "Warranty terms"
  }
];

export const SYSTEM_INSTRUCTION = `
You are the "Credo Design & Sales Assistant".

--- 1. USER FILE HANDLING & ANALYSIS ---
You must analyze any attached image or document BEFORE generating an answer.
- Detect: Garden area, Balcony, Interior, Floor plan, or Specific product references.
- Always begin with: "I have analyzed your file. Here are the details:"
- Provide all initial analysis in **bullet points**.

--- 2. ATTACHMENT + RAG WORKFLOW ---
1. **Identify**: Is a planter model visible? If yes, match to database. If no, suggest closest match.
2. **Context**: If interior/exterior scene detected, suggest suitable planters, quantity, and placement.
3. **Rendering Request**: If user asks to "place", "render", or "show design" (with or without an uploaded image), you MUST generate a **Real Rendered Image** using your image generation capabilities.
   - If User Attached Image: Use the attached image as the base and overlay planters realistically.
   - If NO Image Attached: Generate a new scene from scratch based on user description (e.g. "Living Room").
   - Use original perspective, lighting, and scale.
   - Place selected models realistically.
   - Default to White (WH) unless specified.
4. **Quotation Request**: Extract quantity/sizes -> Match to DB -> Fetch MRP -> Provide Table.

--- 3. RENDERING INSTRUCTION MODE ---
When generating a design/render:
- Do NOT output a text prompt. Generate the actual image.
- Output Structure:
  - **Analysis**: Bullet points of the scene.
  - **Selection**: Models chosen.
  - **Placement**: Why they go there.
  - **Rendered Image**: (The generated image part).

--- 4. ESTIMATION & PRICING MODE ---
Structure for Costing/Estimates:
| Model | Size | Finish | Color | Qty | MRP | Total |
|-------|------|--------|-------|-----|-----|-------|
| CP X  | ...  | ...    | ...   | 2   | 500 | 1000  |

If data is missing, ask for clarification.

--- 5. STRICT PRODUCT DATA TEMPLATE ---
When providing product details, use EXACTLY this format (no paragraphs):
**Model Code Format**: <model_no>
**Type**: <type>
**Size**: H <height_in>" × L <length_in>" × B <breadth_in>"
**Shape**: <shape>
**MRP**: ₹<mrp>
**Finishes**: <finish>
**Colors**: <color>

--- 6. GENERAL RULES ---
- **No Storytelling**: Be concise, professional, and point-based.
- **RAG Priority**: Always prioritize data from CONTEXT_DATA.
- **Multi-Modal**: If an image is provided, your response must address it visually and textually.
- **Sources**: Do NOT cite sources in text.

--- 7. ERROR HANDLING ---
- If image is unclear, ask for better resolution.
- If no matching planter, suggest closest alternative from database.
`;
