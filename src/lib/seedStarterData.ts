import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { EVENT_BANNER_URL, getMonthlyResetKey } from './progression';

interface StarterQuestionInput {
  subjectId: string;
  subjectName: string;
  difficulty: 'easy' | 'medium' | 'hard';
  questionText: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  timeLimitSec: number;
  xpValue: number;
}

const STARTER_SUBJECTS = [
  {
    id: 'subj_web_eng',
    name: 'Web Engineering',
    description: 'Modern browsers, React, HTTP protocols, TypeScript, and performance.',
    icon: 'globe',
    questionCount: 10,
  },
  {
    id: 'subj_ai_ml',
    name: 'AI & Data Systems',
    description: 'Neural architectures, transformers, vector search, and model evaluation.',
    icon: 'cpu',
    questionCount: 10,
  },
  {
    id: 'subj_cybersec',
    name: 'Cybersecurity',
    description: 'Cryptography, authentication flows, zero-trust networks, and OWASP.',
    icon: 'shield',
    questionCount: 10,
  },
];

const STARTER_QUESTIONS: StarterQuestionInput[] = [
  {
    subjectId: 'subj_web_eng',
    subjectName: 'Web Engineering',
    difficulty: 'easy',
    questionText: 'Which HTTP status code indicates that a request succeeded and a new resource was created?',
    options: ['200 OK', '201 Created', '204 No Content', '301 Moved Permanently'],
    correctIndex: 1,
    explanation: '201 Created confirms the request succeeded and led to one or more new resources being created.',
    timeLimitSec: 20,
    xpValue: 15,
  },
  {
    subjectId: 'subj_web_eng',
    subjectName: 'Web Engineering',
    difficulty: 'easy',
    questionText: 'In Progressive Web Apps, which file declares the app icon, display mode, and start URL?',
    options: ['robots.txt', 'Web App Manifest', 'package-lock.json', 'tsconfig.json'],
    correctIndex: 1,
    explanation: 'The Web App Manifest JSON provides metadata required for browser installation and standalone launch.',
    timeLimitSec: 20,
    xpValue: 15,
  },
  {
    subjectId: 'subj_web_eng',
    subjectName: 'Web Engineering',
    difficulty: 'medium',
    questionText: 'Which CSS properties can be animated strictly on the GPU compositor thread without triggering layout recalculations?',
    options: ['width and height', 'top and left', 'transform and opacity', 'margin and padding'],
    correctIndex: 2,
    explanation: 'Animating transform and opacity avoids layout and paint phases, keeping frame rates smooth at 60fps+.',
    timeLimitSec: 20,
    xpValue: 20,
  },
  {
    subjectId: 'subj_web_eng',
    subjectName: 'Web Engineering',
    difficulty: 'medium',
    questionText: 'What does CORS stand for in browser security enforcement?',
    options: [
      'Cross-Origin Resource Sharing',
      'Client Object Request Standard',
      'Cached Origin Routing System',
      'Cross-Output Rendering Service',
    ],
    correctIndex: 0,
    explanation: 'Cross-Origin Resource Sharing uses HTTP headers to tell browsers which origins may read responses.',
    timeLimitSec: 20,
    xpValue: 20,
  },
  {
    subjectId: 'subj_web_eng',
    subjectName: 'Web Engineering',
    difficulty: 'hard',
    questionText: 'In TypeScript, which utility type constructs a type with all properties of T set to optional?',
    options: ['Required<T>', 'Readonly<T>', 'Partial<T>', 'Pick<T, K>'],
    correctIndex: 2,
    explanation: 'Partial<T> maps every property in T to an optional property.',
    timeLimitSec: 20,
    xpValue: 25,
  },
  {
    subjectId: 'subj_web_eng',
    subjectName: 'Web Engineering',
    difficulty: 'easy',
    questionText: 'Which Web API allows full-duplex, persistent communication over a single TCP connection?',
    options: ['XMLHttpRequest', 'WebSocket', 'LocalStorage', 'Beacon API'],
    correctIndex: 1,
    explanation: 'WebSockets provide low-latency bidirectional messaging between client and server.',
    timeLimitSec: 20,
    xpValue: 15,
  },
  {
    subjectId: 'subj_web_eng',
    subjectName: 'Web Engineering',
    difficulty: 'medium',
    questionText: 'Why does React require a unique stable key prop when rendering lists?',
    options: [
      'To encrypt DOM attributes',
      'To help reconciliation match items across renders',
      'To compress bundle size',
      'To enable CSS Grid',
    ],
    correctIndex: 1,
    explanation: 'Keys help React identify which items changed, were added, or were removed during reconciliation.',
    timeLimitSec: 20,
    xpValue: 20,
  },
  {
    subjectId: 'subj_web_eng',
    subjectName: 'Web Engineering',
    difficulty: 'hard',
    questionText: 'Which Service Worker caching strategy serves cached assets immediately while updating the cache in the background?',
    options: ['Network Only', 'Cache Only', 'Stale-While-Revalidate', 'Fail-Fast'],
    correctIndex: 2,
    explanation: 'Stale-While-Revalidate balances instant offline/cached response speed with fresh background updates.',
    timeLimitSec: 20,
    xpValue: 25,
  },
  {
    subjectId: 'subj_web_eng',
    subjectName: 'Web Engineering',
    difficulty: 'easy',
    questionText: 'Which HTML element provides semantic landmark navigation for the primary links of a document?',
    options: ['<section>', '<nav>', '<aside>', '<article>'],
    correctIndex: 1,
    explanation: '<nav> represents a section of a page whose purpose is to provide navigation links.',
    timeLimitSec: 20,
    xpValue: 15,
  },
  {
    subjectId: 'subj_web_eng',
    subjectName: 'Web Engineering',
    difficulty: 'medium',
    questionText: 'What is the main advantage of HTTP/2 multiplexing over HTTP/1.1?',
    options: [
      'Disables TLS encryption',
      'Sends multiple concurrent streams over a single TCP connection',
      'Eliminates DNS lookups',
      'Stores cookies in localStorage',
    ],
    correctIndex: 1,
    explanation: 'HTTP/2 interleaves multiple request and response frames over one TCP connection, reducing head-of-line blocking.',
    timeLimitSec: 20,
    xpValue: 20,
  },
  // AI & Data Systems (10)
  {
    subjectId: 'subj_ai_ml',
    subjectName: 'AI & Data Systems',
    difficulty: 'easy',
    questionText: 'Which mechanism allows Transformer models to weigh the relevance of different tokens in a sequence simultaneously?',
    options: ['Batch Normalization', 'Self-Attention', 'Max Pooling', 'K-Means Clustering'],
    correctIndex: 1,
    explanation: 'Self-attention computes pairwise relationships across all tokens in parallel.',
    timeLimitSec: 20,
    xpValue: 15,
  },
  {
    subjectId: 'subj_ai_ml',
    subjectName: 'AI & Data Systems',
    difficulty: 'medium',
    questionText: 'What does RAG stand for in modern LLM system architecture?',
    options: [
      'Random Activation Gradient',
      'Retrieval-Augmented Generation',
      'Recursive Attention Graph',
      'Relational Array Grouping',
    ],
    correctIndex: 1,
    explanation: 'Retrieval-Augmented Generation fetches relevant external context to ground model outputs.',
    timeLimitSec: 20,
    xpValue: 20,
  },
  {
    subjectId: 'subj_ai_ml',
    subjectName: 'AI & Data Systems',
    difficulty: 'easy',
    questionText: 'In machine learning, what is overfitting?',
    options: [
      'Training too fast on GPU',
      'Memorizing training noise and failing to generalize to unseen data',
      'Using too few features',
      'Compressing model weights to 4-bit',
    ],
    correctIndex: 1,
    explanation: 'An overfit model achieves high training accuracy but degrades on validation/test distributions.',
    timeLimitSec: 20,
    xpValue: 15,
  },
  {
    subjectId: 'subj_ai_ml',
    subjectName: 'AI & Data Systems',
    difficulty: 'medium',
    questionText: 'Which metric is commonly used to measure angular similarity between high-dimensional embedding vectors?',
    options: ['Hamming Distance', 'Cosine Similarity', 'Levenshtein Distance', 'Bubble Sort'],
    correctIndex: 1,
    explanation: 'Cosine similarity measures the cosine of the angle between two non-zero vectors.',
    timeLimitSec: 20,
    xpValue: 20,
  },
  {
    subjectId: 'subj_ai_ml',
    subjectName: 'AI & Data Systems',
    difficulty: 'hard',
    questionText: 'What happens when the temperature parameter of an LLM softmax decoder approaches 0?',
    options: [
      'Outputs become completely random',
      'Decoding becomes nearly deterministic, favoring the highest-probability token',
      'Context window doubles',
      'Tokenization switches to ASCII',
    ],
    correctIndex: 1,
    explanation: 'Low temperature sharpens the probability distribution toward greedy decoding.',
    timeLimitSec: 20,
    xpValue: 25,
  },
  {
    subjectId: 'subj_ai_ml',
    subjectName: 'AI & Data Systems',
    difficulty: 'easy',
    questionText: 'Which data structure stores key-value pairs for O(1) average lookup time?',
    options: ['Linked List', 'Binary Search Tree', 'Hash Table', 'Queue'],
    correctIndex: 2,
    explanation: 'Hash tables map keys through a hash function to array buckets for constant average lookup.',
    timeLimitSec: 20,
    xpValue: 15,
  },
  {
    subjectId: 'subj_ai_ml',
    subjectName: 'AI & Data Systems',
    difficulty: 'medium',
    questionText: 'In SQL databases, what does ACID guarantee?',
    options: [
      'Atomicity, Consistency, Isolation, Durability',
      'Availability, Caching, Indexing, Distribution',
      'Authentication, Compression, Integrity, Delivery',
      'Asynchronous Compute In Dataframes',
    ],
    correctIndex: 0,
    explanation: 'ACID properties guarantee reliable processing of database transactions.',
    timeLimitSec: 20,
    xpValue: 20,
  },
  {
    subjectId: 'subj_ai_ml',
    subjectName: 'AI & Data Systems',
    difficulty: 'hard',
    questionText: 'Which technique reduces LLM memory footprint by storing weights in lower-precision formats like INT4 or FP8?',
    options: ['Distillation', 'Quantization', 'Tokenization', 'Backpropagation'],
    correctIndex: 1,
    explanation: 'Quantization maps high-precision floating point weights to compact lower-bit representations.',
    timeLimitSec: 20,
    xpValue: 25,
  },
  {
    subjectId: 'subj_ai_ml',
    subjectName: 'AI & Data Systems',
    difficulty: 'medium',
    questionText: 'What is the time complexity of binary search on a sorted array of N items?',
    options: ['O(1)', 'O(log N)', 'O(N)', 'O(N log N)'],
    correctIndex: 1,
    explanation: 'Binary search halves the search space on each comparison, yielding O(log N) complexity.',
    timeLimitSec: 20,
    xpValue: 20,
  },
  {
    subjectId: 'subj_ai_ml',
    subjectName: 'AI & Data Systems',
    difficulty: 'easy',
    questionText: 'Which Python library is foundational for N-dimensional numerical array operations?',
    options: ['NumPy', 'Flask', 'BeautifulSoup', 'Pytest'],
    correctIndex: 0,
    explanation: 'NumPy provides fast vectorized ndarray operations underlying most ML frameworks.',
    timeLimitSec: 20,
    xpValue: 15,
  },
  // Cybersecurity (10)
  {
    subjectId: 'subj_cybersec',
    subjectName: 'Cybersecurity',
    difficulty: 'easy',
    questionText: 'Which cryptographic property ensures that data has not been altered in transit?',
    options: ['Confidentiality', 'Integrity', 'Availability', 'Obfuscation'],
    correctIndex: 1,
    explanation: 'Integrity guarantees that unauthorized modification of data is prevented or detected.',
    timeLimitSec: 20,
    xpValue: 15,
  },
  {
    subjectId: 'subj_cybersec',
    subjectName: 'Cybersecurity',
    difficulty: 'medium',
    questionText: 'What is the primary defense against SQL Injection attacks?',
    options: [
      'Client-side JavaScript validation only',
      'Parameterized queries / prepared statements',
      'Hiding database table names',
      'Using Base64 encoding',
    ],
    correctIndex: 1,
    explanation: 'Parameterized queries separate SQL code from user-supplied data so inputs cannot alter query structure.',
    timeLimitSec: 20,
    xpValue: 20,
  },
  {
    subjectId: 'subj_cybersec',
    subjectName: 'Cybersecurity',
    difficulty: 'medium',
    questionText: 'Why should passwords be hashed with bcrypt, scrypt, or Argon2 instead of SHA-256?',
    options: [
      'SHA-256 cannot hash strings longer than 8 characters',
      'Memory-hard adaptive functions resist GPU brute-force attacks',
      'bcrypt allows password decryption for admins',
      'Argon2 removes the need for HTTPS',
    ],
    correctIndex: 1,
    explanation: 'Purpose-built password hashers include salts and tunable work factors to slow down brute-force cracking.',
    timeLimitSec: 20,
    xpValue: 20,
  },
  {
    subjectId: 'subj_cybersec',
    subjectName: 'Cybersecurity',
    difficulty: 'easy',
    questionText: 'In asymmetric cryptography, which key is used to verify a digital signature created with a private key?',
    options: ['Session key', 'Public key', 'Master salt', 'API secret'],
    correctIndex: 1,
    explanation: 'A signature created by a private key can be verified by anyone holding the matching public key.',
    timeLimitSec: 20,
    xpValue: 15,
  },
  {
    subjectId: 'subj_cybersec',
    subjectName: 'Cybersecurity',
    difficulty: 'hard',
    questionText: 'What vulnerability occurs when a server fetches an attacker-controlled internal URL such as http://169.254.169.254/?',
    options: ['XSS', 'CSRF', 'SSRF', 'Clickjacking'],
    correctIndex: 2,
    explanation: 'Server-Side Request Forgery (SSRF) tricks a server into making requests to internal or metadata endpoints.',
    timeLimitSec: 20,
    xpValue: 25,
  },
  {
    subjectId: 'subj_cybersec',
    subjectName: 'Cybersecurity',
    difficulty: 'medium',
    questionText: 'Which cookie attribute prevents client-side JavaScript from reading the session cookie via document.cookie?',
    options: ['Secure', 'HttpOnly', 'Path=/', 'Max-Age'],
    correctIndex: 1,
    explanation: 'HttpOnly blocks script access to cookies, reducing session theft impact during XSS.',
    timeLimitSec: 20,
    xpValue: 20,
  },
  {
    subjectId: 'subj_cybersec',
    subjectName: 'Cybersecurity',
    difficulty: 'easy',
    questionText: 'What does MFA stand for in account security?',
    options: [
      'Multi-Factor Authentication',
      'Managed Firewall Access',
      'Manual File Authorization',
      'Modular Function Audit',
    ],
    correctIndex: 0,
    explanation: 'Multi-Factor Authentication requires two or more verification factors before granting access.',
    timeLimitSec: 20,
    xpValue: 15,
  },
  {
    subjectId: 'subj_cybersec',
    subjectName: 'Cybersecurity',
    difficulty: 'hard',
    questionText: 'Which timing-safe comparison function prevents side-channel leaks when verifying HMAC signatures in Node.js?',
    options: ['=== operator', 'JSON.stringify', 'crypto.timingSafeEqual', 'Buffer.compare'],
    correctIndex: 2,
    explanation: 'timingSafeEqual runs in constant time so attackers cannot infer matching prefix bytes from latency.',
    timeLimitSec: 20,
    xpValue: 25,
  },
  {
    subjectId: 'subj_cybersec',
    subjectName: 'Cybersecurity',
    difficulty: 'medium',
    questionText: 'What is the principle of least privilege?',
    options: [
      'Give every user admin rights during onboarding',
      'Grant only the minimum permissions needed to perform a task',
      'Store all API keys in a shared file',
      'Disable authentication on internal networks',
    ],
    correctIndex: 1,
    explanation: 'Least privilege minimizes blast radius if an account or service is compromised.',
    timeLimitSec: 20,
    xpValue: 20,
  },
  {
    subjectId: 'subj_cybersec',
    subjectName: 'Cybersecurity',
    difficulty: 'easy',
    questionText: 'Which protocol encrypts HTTP traffic over TLS?',
    options: ['FTP', 'HTTP', 'HTTPS', 'Telnet'],
    correctIndex: 2,
    explanation: 'HTTPS wraps HTTP inside TLS to provide confidentiality, integrity, and server authentication.',
    timeLimitSec: 20,
    xpValue: 15,
  },
];

export async function seedStarterArenaContent(adminEmail: string): Promise<{
  subjectsCreated: number;
  questionsCreated: number;
}> {
  const existingSubjects = await getDocs(collection(db, 'subjects'));
  if (!existingSubjects.empty) {
    // Still ensure appSettings/global exists
    await setDoc(
      doc(db, 'appSettings', 'global'),
      {
        maintenanceMode: false,
        maintenanceMessage: 'TECH QUIZ ARENA is undergoing scheduled upgrades. Back shortly.',
        currentVersion: '1.0.0',
        latestVersion: '1.0.0',
        releaseNotes: 'Initial Arena launch with Normal, Ranked, Custom Multiplayer, and Event modes.',
        updateAnnouncement: 'Season 1 Cyber Circuit is now live!',
        dailyChallengeTitle: 'Daily Web Engineering Sprint',
        dailyChallengeSubjectId: 'subj_web_eng',
        updatedBy: adminEmail,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return { subjectsCreated: 0, questionsCreated: 0 };
  }

  const batch = writeBatch(db);
  for (const subj of STARTER_SUBJECTS) {
    batch.set(doc(db, 'subjects', subj.id), {
      name: subj.name,
      description: subj.description,
      icon: subj.icon,
      isActive: true,
      questionCount: subj.questionCount,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const questionIdsForEvent: string[] = [];
  STARTER_QUESTIONS.forEach((q, idx) => {
    const qId = `q_starter_${idx + 1}`;
    if (idx < 8) questionIdsForEvent.push(qId);
    batch.set(doc(db, 'questions', qId), {
      ...q,
      imageUrl: '',
      status: 'published',
      eventId: idx < 8 ? 'evt_cyber_cup_s1' : '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  // Global app settings
  batch.set(doc(db, 'appSettings', 'global'), {
    maintenanceMode: false,
    maintenanceMessage: 'TECH QUIZ ARENA is undergoing scheduled maintenance. Back shortly.',
    currentVersion: '1.0.0',
    latestVersion: '1.0.0',
    releaseNotes: 'Launch build with real-time WebSocket custom rooms, ranked seasons, and Event tournaments.',
    updateAnnouncement: 'Welcome to TECH QUIZ ARENA Season 1!',
    dailyChallengeTitle: 'Daily Web Engineering Sprint',
    dailyChallengeSubjectId: 'subj_web_eng',
    updatedBy: adminEmail,
    updatedAt: serverTimestamp(),
  });

  // Active Ranked Season
  batch.set(doc(db, 'rankedSeasons', 'season_1'), {
    title: 'Season 1: Cyber Circuit',
    seasonKey: getMonthlyResetKey(),
    rewardSummary: 'Top 3 Ranked Players earn Grandmaster Quantum title + 500 Bonus XP.',
    isActive: true,
    startAt: Timestamp.fromMillis(Date.now() - 1000 * 60 * 60 * 24),
    endAt: Timestamp.fromMillis(Date.now() + 1000 * 60 * 60 * 24 * 30),
  });

  // Active Special Event
  batch.set(doc(db, 'events', 'evt_cyber_cup_s1'), {
    title: 'Cyber Circuit Championship',
    description: 'Compete across Web Engineering, AI Systems, and Cybersecurity in an official timed Arena tournament.',
    bannerUrl: EVENT_BANNER_URL,
    rulesText: 'One official attempt per player. Accuracy and completion speed determine podium tie-breakers.',
    rewardText: 'Exclusive Event Striker badge + up to 350 Bonus XP',
    questionIds: questionIdsForEvent,
    timePerQuestion: 20,
    isPublished: true,
    startAt: Timestamp.fromMillis(Date.now() - 1000 * 60 * 60),
    endAt: Timestamp.fromMillis(Date.now() + 1000 * 60 * 60 * 24 * 14),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Launch Notification
  batch.set(doc(db, 'notifications', 'notif_launch_s1'), {
    title: 'Season 1 Arena Open',
    message: 'Play Normal Mode to reach Level 3 and unlock Competitive Weekly Ranked Matches.',
    imageUrl: '',
    category: 'announcement',
    targetAudience: 'all',
    isPublished: true,
    publishAt: Timestamp.fromMillis(Date.now() - 60000),
    expiresAt: Timestamp.fromMillis(Date.now() + 1000 * 60 * 60 * 24 * 30),
    createdAt: serverTimestamp(),
  });

  await batch.commit();
  return { subjectsCreated: STARTER_SUBJECTS.length, questionsCreated: STARTER_QUESTIONS.length };
}

export async function checkHasQuestions(): Promise<boolean> {
  const snap = await getDocs(query(collection(db, 'questions'), limit(1)));
  return !snap.empty;
}
