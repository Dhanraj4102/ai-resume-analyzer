interface AuthUser {
    id: string;
    name: string;
    email: string;
}

interface Job {
    title: string;
    description: string;
    location: string;
    requiredSkills: string[];
}

type FeedbackCategoryKey = "toneAndStyle" | "content" | "structure" | "skills";

interface ATSTip {
    type: "good" | "improve";
    tip: string;
    solution?: string;
    missingKeywords?: string[];
}

interface FeedbackTip {
    type: "good" | "improve";
    tip: string;
    explanation: string;
    originalSnippet?: string;
    solution?: string;
}

interface FeedbackCategory {
    score: number;
    tips: FeedbackTip[];
}

interface DraftScoreSnapshot {
    overallScore: number;
    ATS: number;
    toneAndStyle: number;
    content: number;
    structure: number;
    skills: number;
    scoredAt: string;
}

interface ImprovedResumeDraft {
    markdown: string;
    changesSummary: string[];
    generatedAt: string;
    draftScore?: DraftScoreSnapshot;
}

interface Resume {
    id: string;
    userId?: string;
    companyName?: string;
    jobTitle?: string;
    jobDescription?: string;
    resumeText?: string;
    createdAt?: string;
    imagePath: string;
    resumePath: string;
    feedback: Feedback;
    improvedDraft?: ImprovedResumeDraft;
}

interface Feedback {
    overallScore: number;
    ATS: {
        score: number;
        tips: ATSTip[];
    };
    toneAndStyle: FeedbackCategory;
    content: FeedbackCategory;
    structure: FeedbackCategory;
    skills: FeedbackCategory;
}

interface GeneratedSolution {
    originalSnippet?: string;
    solution: string;
    missingKeywords?: string[];
}
