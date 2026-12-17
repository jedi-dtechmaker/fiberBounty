import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Bug,
  Check,
  CheckCheck,
  CircleCheck,
  Code2,
  CornerDownRight,
  FileText,
  Globe2,
  MousePointer2,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Target,
  Zap,
} from "lucide-react";
import { Brand, SiteHeader } from "@/components/core";
import { HomeBounties } from "@/components/home-bounties";

export default function Home() {
  return (
    <div className="landing">
      <SiteHeader />
      <main>
        <section className="hero section-width">
          <div className="hero-copy">
            <div className="hero-eyebrow">
              <span className="tiny-spark">
                <Sparkles size={13} />
              </span>{" "}
              A LITTLE CURIOSITY. A BETTER INTERNET.
            </div>
            <h1>
              Better software.
              <br />
              <span>
                Rewarded
                <br className="hero-break" /> curiosity.
              </span>
            </h1>
            <p>
              Put your product in fresh hands. Find the bugs you missed. Reward
              the people who help you build better.
            </p>
            <div className="hero-actions">
              <Link className="button button-primary" href="/signup?role=TEAM">
                I need my app tested <ArrowUpRight size={18} />
              </Link>
              <Link className="button button-outline" href="/tasks">
                I want to find bugs <ArrowRight size={17} />
              </Link>
            </div>
            <div className="hero-footnote">
              <span>
                <Check size={14} /> Clear tasks
              </span>
              <span>
                <Check size={14} /> Useful reports
              </span>
              <span>
                <Zap size={13} /> Fiber rewards
              </span>
            </div>
          </div>
          <div
            className="hero-visual"
            aria-label="Illustration of a bug report being accepted and rewarded"
          >
            <div className="visual-grid" />
            <div className="visual-orbit orbit-one" />
            <div className="visual-orbit orbit-two" />
            <span className="floating-symbol symbol-one">
              <Bug size={23} />
            </span>
            <span className="floating-symbol symbol-two">
              <Code2 size={21} />
            </span>
            <div className="preview-browser">
              <div className="preview-toolbar">
                <div className="window-dots">
                  <i />
                  <i />
                  <i />
                </div>
                <span>FROM FOUND TO FIXED</span>
                <ArrowUpRight size={13} />
              </div>
              <div className="preview-content">
                <div className="preview-project">
                  <span className="mini-project">
                    <ScanLine size={21} />
                  </span>
                  <div>
                    <span>EXAMPLE TESTING TASK</span>
                    <strong>Give our checkout a test drive</strong>
                  </div>
                </div>
                <div className="preview-divider" />
                <div className="preview-report-head">
                  <span className="badge badge-blue">
                    <Bug size={11} /> Bug report
                  </span>
                  <span className="preview-time">Illustrative workflow</span>
                </div>
                <h3>
                  Checkout button hides
                  <br />
                  behind the mobile keyboard.
                </h3>
                <div className="preview-label">STEPS TO REPRODUCE</div>
                <div className="preview-step">
                  <span>1</span>Open checkout on mobile
                </div>
                <div className="preview-step">
                  <span>2</span>Tap the delivery address field
                </div>
                <div className="preview-step">
                  <span>3</span>Notice the button is covered
                </div>
                <div className="preview-accepted">
                  <span>
                    <CircleCheck size={17} />
                    <strong>Useful bug. Report accepted.</strong>
                  </span>
                  <CheckCheck size={16} />
                </div>
              </div>
            </div>
            <div className="reward-toast">
              <span className="reward-icon">
                <ArrowDownLeft size={24} />
              </span>
              <div>
                <span>THE NEXT STEP</span>
                <strong>A reward, sent with Fiber.</strong>
              </div>
              <Zap size={20} />
            </div>
            <div className="visual-caption">
              <span /> Report → review → testnet reward
            </div>
          </div>
        </section>
        <div className="principles-strip">
          <div className="section-width">
            <span>
              <Globe2 size={19} />
              Different perspectives. Better products.
            </span>
            <span>
              <Target size={18} />
              Real tasks, with a clear scope
            </span>
            <span>
              <Zap size={18} />
              Small rewards powered by Fiber
            </span>
          </div>
        </div>
        <HomeBounties />
        <section id="how-it-works" className="how-section section-width">
          <div className="section-heading">
            <div>
              <p className="eyebrow">
                THE SHORTEST PATH FROM “OH NO” TO “ALL GOOD”
              </p>
              <h2>
                Find it. Prove it.
                <br />
                <span>Get rewarded.</span>
              </h2>
            </div>
            <p>
              A straightforward loop for teams shipping software and people who
              love making it better.
            </p>
          </div>
          <div className="steps-grid">
            <article className="step-card">
              <div className="step-top">
                <span className="step-icon blue">
                  <Target size={23} />
                </span>
                <span className="step-number">01 /</span>
              </div>
              <h3>A team posts a bounty.</h3>
              <p>
                Choose a flow to test, define what’s in scope, and set a reward
                for each accepted report.
              </p>
              <span className="step-tag">
                FOR SOFTWARE TEAMS <ArrowUpRight size={13} />
              </span>
            </article>
            <article className="step-card">
              <div className="step-top">
                <span className="step-icon lilac">
                  <Bug size={23} />
                </span>
                <span className="step-number">02 /</span>
              </div>
              <h3>A tester finds the friction.</h3>
              <p>
                Explore the agreed scope. Submit clear steps, expected behavior,
                and evidence of what went wrong.
              </p>
              <span className="step-tag">
                FOR CURIOUS MINDS <ArrowUpRight size={13} />
              </span>
            </article>
            <article className="step-card">
              <div className="step-top">
                <span className="step-icon lime">
                  <Zap size={23} />
                </span>
                <span className="step-number">03 /</span>
              </div>
              <h3>Useful work gets a reward.</h3>
              <p>
                The team reviews and approves. The tester supplies a Fiber
                invoice, and the team sends the reward.
              </p>
              <span className="step-tag">
                POWERED BY FIBER <ArrowUpRight size={13} />
              </span>
            </article>
          </div>
        </section>
        <section className="built-section section-width">
          <div className="built-graphic">
            <div className="connection-line" />
            <div className="connection-node">
              <Code2 size={30} />
              <span>Software team</span>
            </div>
            <div className="fiber-connection">
              <Zap size={34} />
              <span>Fiber Network</span>
              <small>PAYMENTS THAT FIT THE TASK</small>
            </div>
            <div className="connection-node">
              <MousePointer2 size={30} />
              <span>Independent tester</span>
            </div>
          </div>
          <div className="built-copy">
            <p className="eyebrow">SMALL CONTRIBUTIONS. REAL RECOGNITION.</p>
            <h2>
              Good feedback shouldn’t
              <br />
              wait for a payday.
            </h2>
            <p>
              Fiber lets teams send individual rewards as useful reports are
              accepted. Every report keeps its review, invoice, and payment
              status together.
            </p>
            <div className="check-line">
              <CircleCheck size={18} />
              Agreed rewards and a clear review process
            </div>
            <div className="check-line">
              <CircleCheck size={18} />A payment record for every settled reward
            </div>
            <div className="testnet-note">
              <span className="testnet-pill">
                <span /> BUILT ON CKB TESTNET
              </span>
              <p>
                This release uses native test CKB with no real monetary value.
                Teams pay after approval; rewards are not held in escrow.
              </p>
            </div>
          </div>
        </section>
        <section className="bottom-cta section-width">
          <div>
            <span className="eyebrow">LET’S MAKE SOMETHING BETTER.</span>
            <h2>
              Your next bug could be
              <br />
              someone else’s breakthrough.
            </h2>
          </div>
          <Link className="button button-lime" href="/signup">
            Find your place <ArrowUpRight size={18} />
          </Link>
          <Bug className="cta-bug" size={160} strokeWidth={1} />
        </section>
      </main>
      <footer className="site-footer section-width">
        <Brand />
        <span>Better software starts with a fresh perspective.</span>
        <Link href="/tasks">
          Explore bounties <ArrowUpRight size={14} />
        </Link>
      </footer>
    </div>
  );
}
