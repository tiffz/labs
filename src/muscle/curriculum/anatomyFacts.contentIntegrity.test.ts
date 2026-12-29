import { describe, expect, it } from 'vitest';
import type { JointType } from '../types/node';
import { ALL_NODES } from './index';
import { getHighlightNodeIdsForTerm, getTermChipNodes } from './anatomyTermMatches';
import { ANATOMY_TERMS } from './anatomyTerms';
import { atlasHeadFaceNodes } from './nodes/atlasHeadFace';
import { atlasSupplementNodes } from './nodes/atlasSupplement';
import { STRUCTURE_DETAILS_BY_ID } from './structureDetailsCatalog';
import { STUDY_GROUPS_BY_MODULE, collectNodeIdsFromGroup, isStudyGroupNodeRef } from './studyGroups';
import type { StudyGroup } from './studyGroups';
import { Z_ANATOMY_BRIDGE } from './zAnatomyBridge';

/**
 * Anatomy the app teaches, checked against published sources read on 2026-12-29.
 *
 * TA2: Terminologia Anatomica, 2nd ed., FIPAT (the numbers below are its entry numbers)
 *      https://fipat.library.dal.ca/ta2/
 * OS:  OpenStax Anatomy & Physiology 2e, chapters 7, 8, 9 and 11
 *      https://openstax.org/books/anatomy-and-physiology-2e/
 * TMA: https://teachmeanatomy.info/
 * Kenhub (second check of each layer): https://www.kenhub.com/en/library/anatomy/
 */
const nodeById = new Map(ALL_NODES.map((n) => [n.id, n]));

/** OS 9.4, and each joint's own TMA page. Intercarpal: kenhub.com/en/library/anatomy/intercarpal-joints */
const JOINT_TYPES: Record<string, JointType> = {
  joint_shoulder: 'ball_socket',
  joint_elbow: 'hinge',
  joint_hip: 'ball_socket',
  joint_knee: 'hinge',
  joint_sternoclavicular: 'saddle',
  joint_acromioclavicular: 'plane',
  joint_proximal_radioulnar: 'pivot',
  joint_wrist: 'ellipsoid',
  joint_thumb_cmc: 'saddle',
  joint_intercarpal: 'plane',
  joint_ankle: 'hinge',
  joint_subtalar: 'plane',
};

describe('joint types', () => {
  it('matches the source for every joint', () => {
    const taught = ALL_NODES.filter((n) => n.type === 'joint').map((n) => [n.id, n.jointType]);
    expect(Object.fromEntries(taught)).toEqual(JOINT_TYPES);
  });

  const TYPE_TERMS: Record<string, JointType> = {
    term_joint_hinge: 'hinge',
    term_joint_ball_socket: 'ball_socket',
    term_joint_pivot: 'pivot',
    term_joint_ellipsoid: 'ellipsoid',
    term_joint_saddle: 'saddle',
    term_joint_plane: 'plane',
  };

  it.each(Object.entries(TYPE_TERMS))('%s highlights every joint of that type and no other', (termId, type) => {
    const term = ANATOMY_TERMS.find((t) => t.id === termId)!;
    const want = Object.keys(JOINT_TYPES).filter((id) => JOINT_TYPES[id] === type);
    expect(getHighlightNodeIdsForTerm(term).sort()).toEqual(want.sort());
    expect(want).toEqual(expect.arrayContaining(term.exampleNodeIds ?? []));
  });

  it('covers every joint type term', () => {
    const taught = ANATOMY_TERMS.filter((t) => t.category === 'joint_type').map((t) => t.id);
    expect(taught.sort()).toEqual(Object.keys(TYPE_TERMS).sort());
  });
});

/** The Latin on each card: a TA2 term or listed synonym, or TA98 (https://ifaa.unifr.ch) where marked. */
const LATIN_NAMES: Record<string, string> = {
  bone_skull: 'Cranium', // 406
  bone_sternum: 'Sternum', // 1129
  // Region name; the entry for the bones is 'Cavea thoracis' (1096). Reported to the owner, not counted.
  bone_ribcage: 'Thorax',
  bone_spine: 'Columna vertebralis', // 1001
  bone_pelvis: 'Pelvis', // 129
  bone_humerus: 'Humerus', // 1180
  bone_radius: 'Radius', // 1210
  bone_ulna: 'Ulna', // 1230
  bone_femur: 'Femur', // TA98 A02.5.04.001
  bone_tibia: 'Tibia', // 1397
  bone_clavicle: 'Clavicula', // 1168
  bone_scapula: 'Scapula', // 1143
  // Region name; the entry for the bones is 'Ossa carpi' (1249). Reported to the owner, not counted.
  bone_carpals: 'Carpus',
  // Region name; the entry for the bones is 'Ossa metacarpi' (1264). Reported to the owner, not counted.
  bone_metacarpals: 'Metacarpus',
  bone_phalanges_hand: 'Phalanges manus', // 1271
  bone_patella: 'Patella', // 1390
  bone_calcaneus: 'Calcaneus', // 1468
  bone_talus: 'Talus', // TA98 A02.5.10.001
  // Region name; the entry for the bones is 'Ossa tarsi' (1447). Reported to the owner, not counted.
  bone_tarsals: 'Tarsus',
  // Region name; the entry for the bones is 'Ossa metatarsi' (1495). Reported to the owner, not counted.
  bone_metatarsals: 'Metatarsus',
  bone_phalanges_foot: 'Phalanges pedis', // 1504
  joint_shoulder: 'Articulatio humeri', // 1764
  joint_elbow: 'Articulatio cubiti', // 1772
  joint_hip: 'Articulatio coxae', // 1873
  joint_knee: 'Articulatio genus', // 1883
  joint_sternoclavicular: 'Articulatio sternoclavicularis', // 1750
  joint_acromioclavicular: 'Articulatio acromioclavicularis', // 1744
  joint_proximal_radioulnar: 'Articulatio radioulnaris proximalis', // 1775
  joint_wrist: 'Articulatio radiocarpalis', // 1786
  joint_thumb_cmc: 'Articulatio carpometacarpalis pollicis', // 1830
  joint_intercarpal: 'Articulationes intercarpales', // 1803
  joint_ankle: 'Articulatio talocruralis', // 1912
  joint_subtalar: 'Articulatio subtalaris', // 1924
  muscle_rectus_abdominis: 'Musculus rectus abdominis', // 2357
  muscle_external_oblique: 'Musculus obliquus externus abdominis', // 2364
  muscle_serratus_anterior: 'Musculus serratus anterior', // 2307
  muscle_latissimus_dorsi: 'Musculus latissimus dorsi', // 2231
  muscle_erector_spinae: 'Musculus erector spinae', // 2254
  muscle_pectoralis_major: 'Musculus pectoralis major', // 2301
  muscle_deltoid_anterior: 'Musculus deltoideus', // 2452
  muscle_deltoid_lateral: 'Musculus deltoideus', // 2452
  muscle_deltoid_posterior: 'Musculus deltoideus', // 2452
  muscle_trapezius_upper: 'Musculus trapezius', // 2226
  muscle_sternocleidomastoid: 'Musculus sternocleidomastoideus', // 2156
  muscle_biceps_brachii: 'Musculus biceps brachii', // 2464
  muscle_triceps_long_head: 'Caput longum musculi tricipitis brachii', // 2472
  muscle_triceps_lateral_head: 'Caput laterale musculi tricipitis brachii', // 2473
  muscle_triceps_medial_head: 'Caput mediale musculi tricipitis brachii', // 2474
  muscle_brachialis: 'Musculus brachialis', // 2469
  muscle_brachioradialis: 'Musculus brachioradialis', // 2496
  muscle_extensor_carpi_radialis: 'Musculus extensor carpi radialis longus', // 2497
  muscle_flexor_carpi_radialis: 'Musculus flexor carpi radialis', // 2481
  muscle_thenar_eminence: 'Eminentia thenaris', // 306
  muscle_hypothenar_eminence: 'Eminentia hypothenaris', // 307
  muscle_flexor_pollicis_brevis: 'Musculus flexor pollicis brevis', // 2522
  muscle_lumbricals_hand: 'Musculi lumbricales manus', // 2532
  muscle_dorsal_interossei_hand: 'Musculi interossei dorsales manus', // 2533
  muscle_flexor_digitorum_superficialis: 'Musculus flexor digitorum superficialis', // 2486
  muscle_extensor_digitorum: 'Musculus extensor digitorum', // 2500
  muscle_quadriceps_rectus_femoris: 'Musculus rectus femoris', // 2614
  muscle_vastus_lateralis: 'Musculus vastus lateralis', // 2618
  muscle_vastus_medialis: 'Musculus vastus medialis', // 2620
  muscle_vastus_intermedius: 'Musculus vastus intermedius', // 2619
  muscle_semitendinosus: 'Musculus semitendinosus', // 2641
  muscle_semimembranosus: 'Musculus semimembranosus', // 2642
  muscle_hamstrings_biceps_femoris: 'Musculus biceps femoris', // 2638
  muscle_gastrocnemius: 'Musculus gastrocnemius', // 2657
  muscle_tibialis_anterior: 'Musculus tibialis anterior', // 2644
  muscle_abductor_hallucis: 'Musculus abductor hallucis', // 2672
  muscle_flexor_digitorum_brevis: 'Musculus flexor digitorum brevis', // 2683
  muscle_lumbricals_foot: 'Musculi lumbricales pedis', // 2685
  muscle_extensor_digitorum_brevis: 'Musculus extensor digitorum brevis', // 2671
  muscle_peroneus_longus: 'Musculus fibularis longus', // 2652
  muscle_gluteus_maximus: 'Musculus gluteus maximus', // 2598
  muscle_gluteus_medius: 'Musculus gluteus medius', // 2599
  muscle_gluteus_minimus: 'Musculus gluteus minimus', // 2600
  muscle_tensor_fasciae_latae: 'Musculus tensor fasciae latae', // 2602
  muscle_adductor_longus: 'Musculus adductor longus', // 2628
  muscle_rhomboid_major: 'Musculus rhomboideus major', // 2232
  muscle_infraspinatus: 'Musculus infraspinatus', // 2458
  muscle_teres_major: 'Musculus teres major', // 2462
  muscle_supraspinatus: 'Musculus supraspinatus', // 2457
  muscle_teres_minor: 'Musculus teres minor', // 2459
  muscle_subscapularis: 'Musculus subscapularis', // 2460
};

describe('Latin names', () => {
  it('matches Terminologia Anatomica for every card', () => {
    const taught = Object.entries(STRUCTURE_DETAILS_BY_ID).map(([id, d]) => [id, d.latinName]);
    expect(Object.fromEntries(taught)).toEqual(LATIN_NAMES);
  });
});

/** Names on the structures that appear only in the full-body atlas, with their TA2 entry. */
const ATLAS_NAMES: Record<string, string> = {
  'Mandible': '835', 'Maxilla': '756', 'Nasal bone': '748', 'Zygomatic bone': '818', 'Hyoid bone': '876',
  'Frontalis': '2056', 'Masseter': '2105', 'Temporalis': '2108', 'Platysma': '2147',
  'Zygomaticus major': '2079', 'Zygomaticus minor': '2080', 'Orbicularis oris': '2073',
  'Orbicularis oculi': '2066', 'Mentalis': '2087', 'Nasalis': '2062', 'Depressor anguli oris': '2076',
  'Depressor labii inferioris': '2083', 'Levator labii superioris': '2081', 'Levator anguli oris': '2084',
  'Levator nasolabialis': '2082', 'Risorius': '2078', 'Bucinator': '2086', 'Corrugator supercilii': '2071',
  'Depressor septi nasi': '2065', 'Procerus': '2061', 'Superior gemellus': '2606', 'Inferior gemellus': '2607',
  'Piriformis': '2604', 'Quadratus femoris': '2608', 'Obturator internus': '2605', 'Soleus': '2660',
  'Gracilis': '2635', 'Sartorius': '2610', 'Splenius capitis': '2273', 'Omohyoid': '2169',
};

describe('atlas names', () => {
  it('are all real structures', () => {
    const taught = [...atlasHeadFaceNodes, ...atlasSupplementNodes].filter((n) => n.atlasOnly).map((n) => n.name);
    expect(taught.sort()).toEqual(Object.keys(ATLAS_NAMES).sort());
  });
});

/**
 * Study muscles whose Latin name holds the word being taught, from a search of TA2 entries
 * 1980-2780. A muscle's insertion on a bone does not make the bone an example.
 */
const NAMING_TERMS: Record<string, { word: RegExp; examples: string[] }> = {
  term_prefix_bi: { word: /\bbiceps\b/i, examples: ['muscle_biceps_brachii', 'muscle_hamstrings_biceps_femoris'] },
  term_prefix_tri: {
    word: /\btriceps\b/i,
    examples: ['muscle_triceps_long_head', 'muscle_triceps_lateral_head', 'muscle_triceps_medial_head'],
  },
  term_prefix_maximus: { word: /\bmaximus\b/i, examples: ['muscle_gluteus_maximus'] },
  term_prefix_minimus: { word: /\bminimus\b/i, examples: ['muscle_gluteus_minimus'] },
  term_prefix_longus: {
    word: /\blongus\b/i,
    examples: ['muscle_extensor_carpi_radialis', 'muscle_adductor_longus', 'muscle_peroneus_longus'],
  },
  term_prefix_brevis: {
    word: /\bbrevis\b/i,
    examples: ['muscle_flexor_pollicis_brevis', 'muscle_flexor_digitorum_brevis', 'muscle_extensor_digitorum_brevis'],
  },
  term_prefix_gluteus: {
    word: /\bgluteus\b/i,
    examples: ['muscle_gluteus_maximus', 'muscle_gluteus_medius', 'muscle_gluteus_minimus'],
  },
};

describe('naming terms', () => {
  it('covers every naming term', () => {
    const taught = ANATOMY_TERMS.filter((t) => t.category === 'naming_prefix').map((t) => t.id);
    expect(taught.sort()).toEqual(Object.keys(NAMING_TERMS).sort());
  });

  it.each(Object.entries(NAMING_TERMS))('%s points only at structures with that name', (termId, { word, examples }) => {
    const term = ANATOMY_TERMS.find((t) => t.id === termId)!;
    const lit = getHighlightNodeIdsForTerm(term).map((id) => nodeById.get(id)!);
    const study = (ids: string[]) => ids.filter((id) => !nodeById.get(id)!.atlasOnly).sort();
    expect(study(lit.map((n) => n.id))).toEqual([...examples].sort());
    expect(study(getTermChipNodes(term).map((n) => n.id))).toEqual([...examples].sort());
    expect(lit.filter((n) => n.atlasOnly && !word.test(n.name)).map((n) => n.name)).toEqual([]);
  });
});

/**
 * Members of each named muscle group. A group may teach fewer than the source lists (the hand
 * groups do) but never a muscle that does not belong.
 * Quadriceps, hamstrings, gluteals: OS 11.6. Deltoid, rotator cuff, triceps, hand: OS 11.5, TA2
 * 2452-2460 and 2471-2474.
 */
const GROUP_MEMBERS: Record<string, { members: string[]; complete: boolean }> = {
  leg_quads: {
    members: [
      'muscle_quadriceps_rectus_femoris',
      'muscle_vastus_lateralis',
      'muscle_vastus_medialis',
      'muscle_vastus_intermedius',
    ],
    complete: true,
  },
  leg_hamstrings: {
    members: ['muscle_hamstrings_biceps_femoris', 'muscle_semitendinosus', 'muscle_semimembranosus'],
    complete: true,
  },
  leg_gluteal: {
    members: ['muscle_gluteus_maximus', 'muscle_gluteus_medius', 'muscle_gluteus_minimus'],
    complete: true,
  },
  sn_deltoid: {
    members: ['muscle_deltoid_anterior', 'muscle_deltoid_lateral', 'muscle_deltoid_posterior'],
    complete: true,
  },
  sn_rotator_cuff: {
    members: ['muscle_supraspinatus', 'muscle_infraspinatus', 'muscle_teres_minor', 'muscle_subscapularis'],
    complete: true,
  },
  arm_triceps: {
    members: ['muscle_triceps_long_head', 'muscle_triceps_lateral_head', 'muscle_triceps_medial_head'],
    complete: true,
  },
  hand_thenar: { members: ['muscle_thenar_eminence', 'muscle_flexor_pollicis_brevis'], complete: false },
  hand_intrinsic: { members: ['muscle_lumbricals_hand', 'muscle_dorsal_interossei_hand'], complete: false },
};

function allGroups(groups: StudyGroup[]): StudyGroup[] {
  return groups.flatMap((g) => [g, ...allGroups(g.children.filter((c): c is StudyGroup => !isStudyGroupNodeRef(c)))]);
}

describe('muscle groups', () => {
  const taught = allGroups(Object.values(STUDY_GROUPS_BY_MODULE).flat())
    .map((g) => [g.id, collectNodeIdsFromGroup(g)] as const)
    .filter(([, ids]) => ids.length > 1 && ids.every((id) => id.startsWith('muscle_')));

  it('lists every multi-muscle group', () => {
    expect(taught.map(([id]) => id).sort()).toEqual(Object.keys(GROUP_MEMBERS).sort());
  });

  it.each(taught)('%s holds only real members', (id, ids) => {
    const { members, complete } = GROUP_MEMBERS[id]!;
    expect(members).toEqual(expect.arrayContaining(ids));
    if (complete) expect([...ids].sort()).toEqual([...members].sort());
  });
});

/**
 * Which 3D parts make up which structure. For bones the source gives the parts of a whole; for
 * muscles the part's own anatomical name has to contain the name the learner sees.
 */
const PARTS_OF: Array<[nodeId: string, count: number, part: RegExp]> = [
  // OS 7.2, 7.4, 8.2: brain case, sternum, 12 ribs with costal cartilages.
  ['bone_skull', 3, /^(Frontal|Occipital|Parietal) bone$/],
  ['bone_sternum', 3, /^(Body of sternum|Manubrium|Xiphoid process)$/],
  ['bone_ribcage', 19, /^\d+(st|d|rd|th) (rib|costal cartilage)$/],
  ['bone_pelvis', 1, /^Hip bone$/],
  // OS 8.2: eight carpals, five metacarpals, fourteen finger bones.
  ['bone_carpals', 8, /^(Scaphoid|Lunate|Triquetrum|Pisiform|Trapezium|Trapezoid|Capitate|Hamate) bone$/],
  ['bone_metacarpals', 5, /^[1-5](st|d|th) metacarpal bone$/],
  ['bone_phalanges_hand', 14, /^(Distal|Middle|Proximal) phalanx of [1-5](st|d|rd|th) finger$/],
  // OS 8.4: seven tarsals, of which the talus and calcaneus have their own cards.
  ['bone_tarsals', 5, /^(Cuboid|Navicular|(Medial|Intermediate|Lateral) cuneiform) bone$/],
  ['bone_metatarsals', 5, /^[1-5](st|d|rd|th) metatarsal bone$/],
  ['bone_phalanges_foot', 14, /^(Distal|Middle|Proximal) phalanx of [1-5](st|d|rd|th) finger of foot$/],
  // OS 11.3: the three columns of the erector spinae.
  ['muscle_erector_spinae', 4, /^(Iliocostalis|Longissimus|Spinalis) (lumborum|thoracis) muscle$/],
];

/** The model's own label is misspelt or misnamed; `compartmentFacts.test.ts` checks these by position. */
const MISLABELLED_PARTS: Record<string, string> = {
  'Long head of biceps brachii muscle': 'muscle_triceps_long_head',
  'Medial head of biceps brachii muscle': 'muscle_triceps_medial_head',
  'Scapular part of deltoid uscle': 'muscle_deltoid_posterior',
  'Depressor labii superioris': 'muscle_depressor_labii_superioris',
};

/** Same structure, another accepted name (TA2 2652, 2453-2455, 2460, and the joints of OS 9.6). */
const SAME_STRUCTURE: Record<string, RegExp> = {
  muscle_peroneus_longus: /^Fibularis longus$/,
  muscle_deltoid_anterior: /^Clavicular part of deltoid muscle$/,
  muscle_deltoid_lateral: /^Acromial part of deltoid muscle$/,
  muscle_deltoid_posterior: /^Scapular part of deltoid/,
  muscle_subscapularis: /^Subscapular muscle$/,
  muscle_external_oblique: /^External abdominal oblique$/,
  muscle_lumbricals_hand: /^Lumbricals muscles of hand$/,
  muscle_lumbricals_foot: /^Lumbrical muscles of foot$/,
  muscle_dorsal_interossei_hand: /^Dorsal interosseus muscles ?(of|d) [1-5](st|d|th) metacarpal bone$/,
  muscle_triceps_lateral_head: /^Lateral head of triceps brachii muscle$/,
  joint_elbow: /^Articular capsule of elbow$/,
  joint_shoulder: /^Articular capsule of glenohumeral joint$/,
  joint_sternoclavicular: /^Articular capsule of sternoclavicular joint\*$/,
  joint_wrist: /^Articular capsule of wrist$/,
};

describe('3D parts belong to the structure they light up', () => {
  const partName = (raw: string) => raw.replace(/\.r$/, '');

  it.each(PARTS_OF)('%s is made of %i known parts', (nodeId, count, part) => {
    const names = Z_ANATOMY_BRIDGE.filter((e) => e.nodeId === nodeId).map((e) => partName(e.zAnatomyName));
    expect(names.filter((name) => !part.test(name))).toEqual([]);
    expect(new Set(names).size).toBe(count);
  });

  it('names the same structure in the model and on the card', () => {
    const grouped = new Set(PARTS_OF.map(([nodeId]) => nodeId));
    // No card yet: waived in tools/muscle-anatomy/coverage-waivers.json. Not counted as checked.
    const noCard = new Set(['muscle_iliacus']);
    expect([...noCard].filter((id) => nodeById.has(id))).toEqual([]);
    const wrong = Z_ANATOMY_BRIDGE.filter((e) => !grouped.has(e.nodeId) && !noCard.has(e.nodeId)).flatMap((e) => {
      const name = partName(e.zAnatomyName);
      const shown = nodeById.get(e.nodeId)?.name ?? '(no such structure)';
      const ok =
        MISLABELLED_PARTS[name] === e.nodeId ||
        SAME_STRUCTURE[e.nodeId]?.test(name) ||
        name.toLowerCase().includes(shown.toLowerCase());
      return ok ? [] : [`${name} lights up ${shown}`];
    });
    expect(wrong).toEqual([]);
  });
});

/**
 * Layer labels, only where a source says so outright. 0 is what the app calls superficial, 2 deep.
 * Muscles the sources place loosely, or differ on, are left out rather than guessed.
 */
const LAYERS: Array<[muscle: string, name: RegExp, depth: 0 | 2, source: string]> = [
  ['External oblique', /^External (abdominal )?oblique/, 0, 'OS 11.4; TMA'],
  ['Latissimus dorsi', /^Latissimus dorsi/, 0, 'TMA, superficial back'],
  ['Trapezius', /trapezius/i, 0, 'TMA, superficial back'],
  ['Pectoralis major', /pectoralis major/i, 0, 'TMA, pectoral region'],
  ['Sternocleidomastoid', /^Sternocleidomastoid/, 0, 'Wikipedia'],
  ['Platysma', /^Platysma/, 0, 'Wikipedia'],
  ['Brachioradialis', /^Brac?h?ioradialis/, 0, 'TMA, posterior forearm, superficial'],
  ['Extensor carpi radialis longus', /^Extensor carpi radialis longus/, 0, 'TMA, superficial'],
  ['Extensor digitorum', /^Extensor digitorum(\.r)?$/, 0, 'TMA, superficial'],
  ['Flexor carpi radialis', /^Flexor carpi radialis/, 0, 'OS 11.5; TMA'],
  ['Gluteus maximus', /^Gluteus maximus/, 0, 'TMA'],
  ['Tensor fasciae latae', /^Tensor fasciae latae/, 0, 'TMA, superficial gluteal'],
  ['Sartorius', /^Sartorius/, 0, 'TMA'],
  ['Gracilis', /^Gracilis/, 0, 'TMA, most superficial of the medial thigh'],
  ['Gastrocnemius', /gastrocnemius(?! orig)/i, 0, 'OS 11.6; TMA'],
  ['Fibularis longus', /^(Fibularis|Peroneus) longus/, 0, 'TMA, lateral leg'],
  ['Abductor hallucis', /^Abductor hallucis/, 0, 'TMA, first plantar layer'],
  ['Flexor digitorum brevis', /^Flexor digitorum brevis/, 0, 'TMA, first plantar layer'],
  ['Piriformis', /^Piriformis/, 2, 'OS 11.6; TMA, deep gluteal'],
  ['Gemelli', /gemellus/i, 2, 'OS 11.6; TMA, deep gluteal'],
  ['Quadratus femoris', /^Quadratus femoris/, 2, 'OS 11.6; TMA, deep gluteal'],
  ['Obturator internus', /^Obturator internus/, 2, 'OS 11.6; TMA, deep gluteal'],
  ['Subscapularis', /^Subscapular/, 2, 'OS 11.5'],
];

/** The first lies under the second: OS 11.3, 11.5, 11.6 and TMA. */
const LIES_UNDER: Array<[deeper: string, over: string]> = [
  ['muscle_brachialis', 'muscle_biceps_brachii'],
  ['muscle_triceps_medial_head', 'muscle_triceps_long_head'],
  ['muscle_triceps_medial_head', 'muscle_triceps_lateral_head'],
  ['muscle_vastus_intermedius', 'muscle_quadriceps_rectus_femoris'],
  ['muscle_semimembranosus', 'muscle_semitendinosus'],
  ['muscle_soleus', 'muscle_gastrocnemius'],
  ['muscle_gluteus_medius', 'muscle_gluteus_maximus'],
  ['muscle_gluteus_minimus', 'muscle_gluteus_medius'],
  ['muscle_rhomboid_major', 'muscle_trapezius_upper'],
  ['muscle_splenius_capitis', 'muscle_trapezius_upper'],
];

/**
 * Labelled intermediate, but superficial in the sources. The atlas layers are generated
 * by `scripts/sync-atlas-mesh-registry.mjs`, which has no pattern for these names, so the fix belongs
 * there. Listed so a new mistake still fails; not counted as checked.
 */
const KNOWN_WRONG_LAYERS = [
  // Superficial, but muscle-study-journey.spec.ts pins the torso peel count that this would change.
  'Latissimus dorsi',
  // Study cards held back until their atlas parts can move too, or the peel would split the muscle.
  'Gracilis',
  'Peroneus longus',
  'Abductor hallucis on medial process of calcaneal tuberosity.001',
  'Abductor hallucis on medial process of calcaneal tuberosity.002',
  'Abductor hallucis on medial process of calcaneal tuberosity.r',
  'Bracioradialis muscle-Humeral insertion.r',
  'Fibularis longus on lateral side of fibula.r',
  'Flexor digitorum brevis on 3d medial phalanx.r',
  'Flexor digitorum brevis on medial process of calcaneal tube',
  'Flexor digitorum brevis on medial process of calcaneal tubero.r',
  "Gracilis on 'patte d'oie'.r",
  'Gracilis muscle-Pubic insertion.r',
];

describe('muscle layers', () => {
  const muscles = ALL_NODES.filter((n) => n.type === 'muscle');

  it.each(LAYERS)('%s', (_muscle, name, depth) => {
    const parts = muscles.filter((n) => name.test(n.name));
    expect(parts.length).toBeGreaterThan(0);
    const wrong = parts.filter((n) => n.layerDepth !== depth).map((n) => n.name);
    expect(wrong.sort()).toEqual(parts.map((n) => n.name).filter((n) => KNOWN_WRONG_LAYERS.includes(n)).sort());
  });

  it.each(LIES_UNDER)('%s lies under %s', (deeper, over) => {
    expect(nodeById.get(deeper)!.layerDepth).toBeGreaterThan(nodeById.get(over)!.layerDepth);
  });
});
