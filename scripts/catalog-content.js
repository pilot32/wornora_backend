const jewelleryCare = 'Wipe with a soft, dry cloth after wearing. Keep away from water, perfume and lotions, and store separately in a dry pouch.';

// Colour describes the photographed piece, not a choice of separate variants.
const pieces = {
    'red-printed-kurti': ['Red', '#a32a2c', 'A red printed kurti with repeating black and cream motifs, a V-neck and long sleeves. The cotton-blend fabric pairs easily with solid trousers.', 'Wash inside out in cold water with similar colours. Use a mild detergent, dry in shade and iron on low.'],
    'white-floral-corset-top': ['White', '#f4efe6', 'A white cotton-blend corset-style top with a scattered floral print, wide straps and a gathered neckline.', 'Hand wash cold with mild detergent. Reshape while damp, dry in shade and press on low from the reverse.'],
    'heritage-tassel-earrings': ['Gold', '#b68b40', 'Gold-tone drop earrings with floral tops, openwork centres and long bell-tipped tassels.'],
    'ruby-drop-earrings': ['Red and gold', '#9d293a', 'Gold-tone drop earrings with deep red teardrop centres, pale stone accents and long bell-tipped tassels.'],
    'pearl-temple-earrings': ['Ivory and gold', '#e5d8bb', 'Gold-tone chandelier earrings with latticework centres, ivory bead strands and a fringe of small gold-tone drops.'],
    'kundan-ear-cuff': ['Clear and gold', '#dfcfaa', 'A curved gold-tone ear cuff with clear teardrop accents and a cluster of miniature bell drops.'],
    'antique-statement-ring': ['Gold', '#ad8036', 'A wide gold-tone statement ring with a pale centre accent and a fringe of small bells.'],
    'charm-box-ring': ['Gold', '#b68b40', 'A gold-tone ring with a sculpted central motif and small dangling charms.'],
    'floral-motif-ring': ['Gold', '#b68b40', 'A gold-tone statement ring with an open floral motif, leaf details and dangling bead clusters.'],
    'ruby-jhumka-ring': ['Red and gold', '#9d293a', 'A broad gold-tone ring with a red centre accent, pale surrounding details and a bell fringe.'],
    'crystal-tassel-earrings': ['Clear and gold', '#dfcfaa', 'Gold-tone tassel earrings with clear accents in pointed tops and long strands of tiny bell drops.'],
};

module.exports = Object.fromEntries(Object.entries(pieces).map(([slug, [name, hex, description, care]]) => [
    slug, { colors: [{ name, hex }], description, careInstructions: care || jewelleryCare },
]));
