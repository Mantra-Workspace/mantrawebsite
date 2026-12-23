import type { Department, ExampleTicket, ExamQuestion, TrainingContent } from "./interviews";

// The training Mantra starts with. Admins edit it in the Admin portal; from then on their version
// is used. Server only, because it holds the right answers.

const list = <T>(prefix: string, rows: Omit<T, "id">[]) =>
  rows.map((r, i) => ({ id: `${prefix}${i + 1}`, ...r }) as T);
const q = (text: string, right: number, ...options: string[]) => ({ text, right, options });

const PRIVACY = `# Keep it private
What people write in a ticket stays inside the Mantra team. Don't post screenshots of it, and don't talk about it with friends.
- Never ask anyone for a password, a login code or a cookie. Mantra never needs one.
- If someone sends you one by accident, tell them to change it right away.
- Only open an account or a workspace when you need it for the ticket or case in front of you.

# Your own friends
Don't handle a ticket or case about yourself, a friend, or someone you're arguing with. Let someone else take it.`;

const staff: TrainingContent = {
  passScore: 80,
  docs: list<TrainingContent["docs"][number]>("doc", [
    {
      title: "Welcome to the team",
      body: `Welcome, and well done on getting this far. You're here to become a Trial Staff Member at Mantra.

# What Mantra is
Mantra is a workspace for Roblox groups. Groups use it to run their staff team, sessions, documents and Discord server from one place.

# What staff do
Staff answer support tickets. People write to us when something doesn't work, when they're stuck, or when they have a question.
- Read the whole ticket before you answer.
- Help the person, or find someone who can.
- Stay kind, also when they aren't.

# What this training looks like
First you read these guides. Then there's a short exam, and after that a few example tickets to answer. An admin reads your answers and sends you your result.`,
    },
    {
      title: "Working on a ticket",
      body: `You find tickets in the Staff portal, under Support tickets.

# Step by step
- Claim the ticket first. That way two people don't answer the same one.
- Read everything the person wrote, and any private notes.
- Answer the question they asked. If something is missing, ask for it.
- When it's fixed and they're happy, mark the ticket as solved.

# If you get stuck
It's fine not to know. Leave a private note with what you already tried, and pass it to an admin. Then tell the person that someone else is looking at it.

# If you have to go
Release the ticket so someone else can pick it up. Don't leave people waiting on a ticket you claimed.`,
    },
    {
      title: "How we write",
      body: `Write like you'd talk to someone you want to help.
- Say hello and use their name if you know it.
- Use short sentences and normal words.
- Give steps one by one when they have to do something.
- Say what happens next, so they aren't left guessing.

# When someone is angry
Don't argue. Say sorry for the trouble, tell them what you can do, and do it. If they threaten or insult people, stop and ask a moderator to have a look.

# Don't promise things
Never promise a date, a refund, a free plan or a new feature. Say that you'll pass it on.`,
    },
    { title: "Privacy and safety", body: PRIVACY },
  ]),
  questions: list<ExamQuestion>("q", [
    q(
      "You open a new ticket and want to answer it. What do you do first?",
      1,
      "Mark it as solved",
      "Claim it",
      "Send a saved reply",
      "Write a private note",
    ),
    q(
      "Someone can't log in. What should you never ask for?",
      2,
      "What they see on the screen",
      "Their Roblox username",
      "Their password or login code",
      "When it started",
    ),
    q(
      "Someone asks for their money back. What do you say?",
      0,
      "That you'll pass it to an admin who can look at it",
      "That they'll get it tomorrow",
      "That we never give money back",
      "Nothing, you close the ticket",
    ),
    q(
      "You don't know the answer to a ticket. What's best?",
      3,
      "Guess",
      "Leave it and hope someone sees it",
      "Tell them it can't be fixed",
      "Leave a private note and pass it to an admin",
    ),
    q(
      "Who can see a private note on a ticket?",
      1,
      "Everyone",
      "Only the Mantra team",
      "The person who opened the ticket",
      "Only you",
    ),
    q(
      "A friend of yours opens a ticket about their own workspace. What do you do?",
      2,
      "Answer it first, because you know them",
      "Tell them the answer in a DM",
      "Let someone else take it",
      "Close it",
    ),
    q(
      "When do you mark a ticket as solved?",
      0,
      "When the problem is fixed and nothing is left to answer",
      "Right after your first reply",
      "When you've had it for a day",
      "When the person gets annoying",
    ),
    q(
      "Someone is angry because the bot stopped working. What's a good first reply?",
      3,
      '"Calm down first, then we can talk."',
      '"It works for everyone else."',
      '"Not my problem, I only answer tickets."',
      '"Sorry about that. I\'ll help you get it working. What do you see when you use a command?"',
    ),
    q(
      "You claimed a ticket but you have to leave for the day. What do you do?",
      1,
      "Keep it, they can wait",
      "Release it so someone else can help",
      "Mark it as solved",
      "Delete your replies",
    ),
    q(
      "Someone asks when a new feature is coming. What do you say?",
      2,
      "Next week",
      "Never",
      "That you can't promise a date, but you'll pass on that they want it",
      "That they should stop asking",
    ),
  ]),
  tickets: list<ExampleTicket>("t", [
    {
      from: "Riley",
      subject: "The bot doesn't do anything",
      message:
        "hi i added the mantra bot to my server but it doesnt do anything?? nobody gets their roles. can u help",
      followUp:
        "ok i typed /setup but it asks for a code. where do i find that? i am the owner of the server",
      lookFor:
        "Friendly, and asks what they already did or explains to link the server. The code is on the Bot page of their workspace, and /setup is used inside the Discord server.",
    },
    {
      from: "Jordan",
      subject: "WHERE IS MY PLAN",
      message:
        "I paid for Pro two days ago and my workspace still says Free. This is a joke. Fix it NOW or give me my money back.",
      followUp: "Fine. How long is this going to take?",
      lookFor:
        "Says sorry, stays calm, asks which workspace it is, and passes it to an admin. Doesn't promise a refund or a time.",
    },
    {
      from: "Casey",
      subject: "Can't log in",
      message:
        "Hello, I can't get into my account anymore. My Discord name is casey and I can send you my password if that helps you to check it.",
      followUp: "",
      lookFor:
        "Says never to share a password. Asks what they see when they log in, and gives a next step.",
    },
  ]),
};

const moderator: TrainingContent = {
  passScore: 80,
  docs: list<TrainingContent["docs"][number]>("doc", [
    {
      title: "Welcome to the team",
      body: `Welcome, and well done on getting this far. You're here to become a Trial Moderator at Mantra.

# What moderators do
Moderators keep Mantra and its Discord server safe and friendly.
- Look at reports, called flags, about workspaces and posts.
- Warn, time out, kick or ban people who break the rules, and add proof.
- Help with support tickets when staff need it.

# What makes a good moderator
You stay calm, you're fair to everyone, and you can explain every decision you make.

# What this training looks like
First you read these guides. Then there's a short exam, and after that a few example tickets to answer. An admin reads your answers and sends you your result.`,
    },
    {
      title: "Choosing a punishment",
      body: `Start small. Most people stop after a warning.
- Warning: a first, small thing, like spam or being rude once.
- Timeout: they keep going after a warning, or a chat needs to cool down.
- Kick: warnings and timeouts didn't help.
- Ban: scams, threats, hate, sharing someone's private details, or coming back again and again.

# Before you do anything
- Read the messages around it, not only the one that was reported.
- Look the person up under Player history to see what happened before.
- Choose the smallest punishment that stops the problem.

# Dangerous things
If someone is in danger, or it's a scam or a threat, don't wait. Stop it first, save the proof, and tell an admin right away.`,
    },
    {
      title: "Proof and cases",
      body: `Every punishment you give with the Mantra Moderation bot becomes a case with its own number.

# Always add proof
Go to My actions and add a screenshot or a clip to each case. Show the whole message, who wrote it and when.

# What happens next
Someone else looks at your case in the review queue.
- Approved: the punishment stays.
- Declined: it's undone in Discord.

You never approve your own cases. If one of yours is declined, read why and ask if you don't understand it.

# Write a clear reason
"Posted a fake Robux link in general after a warning" is a good reason. "Being annoying" is not.`,
    },
    { title: "Privacy and fairness", body: PRIVACY },
  ]),
  questions: list<ExamQuestion>("q", [
    q(
      "Someone spams a few messages for the first time. What fits best?",
      0,
      "A warning",
      "A ban",
      "A kick",
      "Nothing, ever",
    ),
    q(
      "Someone posts a link to a fake Robux site. What do you do?",
      3,
      "Wait and see if anyone clicks it",
      "Give a warning and leave the link",
      "Ask them to stop doing that",
      "Save proof, remove the link and ban them",
    ),
    q(
      "What do you look at before you punish someone?",
      1,
      "How many friends they have",
      "The messages around it and their history",
      "How long they've been on Roblox",
      "Only the message that was reported",
    ),
    q(
      "What has to be on every case?",
      2,
      "A joke",
      "The names of everyone in the chat",
      "Proof and a clear reason",
      "Nothing, the number is enough",
    ),
    q(
      "Your case was declined. What happens to the punishment?",
      1,
      "It stays",
      "It's undone in Discord",
      "It gets longer",
      "You get punished instead",
    ),
    q(
      "Your friend breaks a rule. What do you do?",
      2,
      "Ignore it",
      "Ban them right away to look fair",
      "Let another moderator handle it",
      "Warn them in a DM and tell nobody",
    ),
    q(
      "Which is the best reason on a case?",
      3,
      '"annoying"',
      '"broke rules"',
      '"I told them to stop"',
      '"Kept insulting two members after a warning"',
    ),
    q(
      "Someone says they'll post another member's home address. What do you do?",
      0,
      "Stop it right away, save proof and tell an admin",
      "Wait to see if they really do it",
      "Tell them to do it somewhere else",
      "Give a warning and move on",
    ),
    q(
      "Someone asks you why another person was banned. What do you say?",
      2,
      "Everything you know",
      "You send them the screenshots",
      "That you don't talk about other people's cases",
      "You make up a reason",
    ),
    q(
      "Someone insults you while you're handling their case. What do you do?",
      1,
      "Insult them back",
      "Stay calm, and ask another moderator to take over if needed",
      "Ban them for as long as you can",
      "Leave the team",
    ),
  ]),
  tickets: list<ExampleTicket>("t", [
    {
      from: "Morgan",
      subject: "Banned for no reason",
      message:
        "I got banned from the Mantra server and I did NOTHING. Your mods are abusing. Unban me now.",
      followUp: "ok maybe i sent a link but it was just a joke, everyone does it. so unban me?",
      lookFor:
        "Stays calm, says the case will be looked at, and explains how to appeal. Doesn't promise an unban or argue. Lets someone who didn't give the ban decide.",
    },
    {
      from: "Taylor",
      subject: "Someone is scamming people",
      message:
        "hey theres a guy in the server sending people DMs that they won robux and have to log in on his site. my friend already lost his account",
      followUp:
        "yes i have screenshots, his name is freerbx_giveaway. what should my friend do now?",
      lookFor:
        "Takes it seriously, asks for screenshots and the name, tells people not to open the link. The friend should change their password and contact Roblox. Tells an admin.",
    },
    {
      from: "Sam",
      subject: "Report about a moderator",
      message:
        "One of your moderators timed me out because I beat them in a game. I want to know who else they did this to.",
      followUp: "",
      lookFor:
        "Thanks them, asks for proof, and passes it to an admin because it's about a team member. Doesn't share other people's cases.",
    },
  ]),
};

export const DEFAULT_TRAINING: Record<Department, TrainingContent> = { staff, moderator };
