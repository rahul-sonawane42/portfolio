export interface Project {
  name: string;
  status?: string;
  stack: string[];
  points: string[];
  repo: string;
}

export interface Role {
  title: string;
  org: string;
  period: string;
  points: string[];
}

export const profile = {
  name: "Rahul Sonawane",
  role: "AI / ML and GenAI Developer",
  location: "Pune, Maharashtra",
  phone: "9311880612",
  email: "rahulsonawane280305@gmail.com",
  linkedin: "https://linkedin.com/in/rahul-sonawane28",
  github: "https://github.com/rahul-sonawane42",
  resume: "/Rahul_Sonawane_Resume.pdf",
  bio: "MCA student with strong programming fundamentals in Python, C++ and C, and hands-on experience building, testing and debugging AI systems end to end: a from-scratch NumPy OCR & neural network, a Gemini-powered Linux shell with built-in safety checks, and a real-time GNN-based physics engine.",
};

export const experience: Role[] = [
  {
    title: "Web Master",
    org: "SPPU ACM Student Chapter",
    period: "Current",
    points: ["Currently working as a Web Master for the chapter."],
  },
  {
    title: "Head of Accounts",
    org: "FIESTRON Tech Fest, KC College",
    period: "Leadership",
    points: [
      "Managed the accounts for FIESTRON, KC College's annual tech fest with 500+ participants.",
    ],
  },
  {
    title: "Volunteer",
    org: "International Conference on Artificial Intelligence - Horizons: Navigating Future Frontiers, KC College",
    period: "Extra-curricular",
    points: [
      "Contributed to organizing a conference on Artificial Intelligence with 300+ participants.",
    ],
  },
];

export const projects: Project[] = [
  {
    name: "Canvas-to-Matrix: Framework-Free Neural Inference Engine",
    stack: ["Python", "NumPy", "OpenCV", "Pygame"],
    repo: "https://github.com/rahul-sonawane42/canvas-mnist",
    points: [
      "Built an end-to-end OCR backend and neural inference engine from scratch in pure NumPy, with no external ML framework, running matrix dot products at 60 FPS on CPU.",
      "Engineered a 784-256-128-47 Multi-Layer Perceptron on the EMNIST Balanced dataset, implementing forward propagation, chain-rule backpropagation, Categorical Cross-Entropy loss and an Adam optimizer to reach 84.77% unseen test accuracy in 17 epochs.",
      "Developed an OpenCV segmentation pipeline with 1D horizontal bounding-box clustering to merge disconnected strokes (e.g., 'i', 'j'), dynamic word-gap spacing, and a Levenshtein-distance spellchecker to refine raw probability outputs.",
    ],
  },
  {
    name: "Graph-to-Physics: AI-Driven Physics & Collision Engine",
    stack: ["Python", "PyTorch", "Pygame"],
    repo: "https://github.com/rahul-sonawane42/neural-physics",
    points: [
      "Designed and implemented a real-time hybrid neural physics engine pairing GINEConv graph networks with Position-Based Dynamics (PBD) to eliminate autoregressive hallucinations and phantom energy bugs.",
      "Validated and performance-tested the model on up to 260 particles at a locked 60 FPS (under 3 ms GNN inference latency) with sub-0.05 masked PINN loss, resolving multi-layer pile jitter via support-gated velocity syncing.",
      "Built a vectorized cKDTree spatial partitioning solver with 4D relative edge feature engineering, real-time thermodynamic telemetry, interactive force fields and an industrial hopper/chute stress simulator.",
    ],
  },
  {
    name: "AiSH: Custom Python Shell",
    stack: ["Python", "Google Gemini API", "Linux OS"],
    repo: "https://github.com/rahul-sonawane42/aish",
    points: [
      "Built a dual-mode AI Linux terminal that translates natural-language intent into safe Unix pipelines, removing the need to memorize command syntax.",
      "Integrated the Gemini LLM API with strict prompt constraints and a local pre-execution safety parser that intercepted 100% of destructive AI-generated commands (e.g., rm -rf).",
      "Added automated 7-day rolling backups with zero command-history loss on sudden termination, without blocking the main UI thread.",
      "Decoupled I/O using Python multithreading and hooked GNU Readline for instant disk synchronization.",
    ],
  },
];

export const skills: Record<string, string[]> = {
  Languages: ["Python", "C++", "C", "Assembly Programming"],
  "AI / ML": [
    "PyTorch",
    "Graph Neural Networks",
    "PINNs",
    "NumPy",
    "OpenCV",
    "Gemini API",
  ],
  "Tools & Systems": [
    "Git",
    "GitHub",
    "Linux",
    "Python Multithreading",
    "Pygame",
  ],
  Databases: ["MySQL", "MongoDB", "PostgreSQL"],
};

export const education = [
  {
    degree: "Master of Computer Applications",
    school: "Savitribai Phule Pune University",
    period: "Expected 2027",
    note: "Grade: 8.56 CGPA (Ongoing)",
  },
  {
    degree: "Bachelor of Science (Computer Science)",
    school: "Kishinchand Chellaram College, Mumbai",
    period: "2022 - 2025",
    note: "Grade: 9.95 CGPA",
  },
];
