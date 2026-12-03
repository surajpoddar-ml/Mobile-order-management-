import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Trophy,
  Crown,
  Medal,
  Award,
  TrendingUp,
  ShieldCheck,
  Radio,
  Sparkles,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';
import api from '../../services/api';
import { getSocket } from '../../services/socket';

const formatInr = (val) =>
  Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

export const RetailerTopBuyers = () => {
  const [data, setData] = useState({
    topThree: [],
    myRanking: {
      rank: null,
      retailerId: '',
      totalPurchaseAmount: 0,
      amountToTop3: 0,
      isInTop3: false
    },
    stats: {
      rankedRetailersCount: 0,
      totalActiveRetailers: 0
    },
    lastUpdated: null
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pulseLive, setPulseLive] = useState(false);
  const isMountedRef = useRef(true);

  const loadRankings = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    try {
      const res = await api.rankings.getRetailerRanking();
      if (!isMountedRef.current) return;
      if (res && res.success) {
        setData({
          topThree: Array.isArray(res.topThree) ? res.topThree : [],
          myRanking: res.myRanking || {
            rank: null,
            retailerId: '',
            totalPurchaseAmount: 0,
            amountToTop3: 0,
            isInTop3: false
          },
          stats: res.stats || { rankedRetailersCount: 0, totalActiveRetailers: 0 },
          lastUpdated: res.lastUpdated || new Date().toISOString()
        });
        setError('');
        if (isSilent) {
          setPulseLive(true);
          setTimeout(() => {
            if (isMountedRef.current) setPulseLive(false);
          }, 1800);
        }
      } else {
        setError(res?.message || 'Unable to load Top Buyer rankings.');
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setError(err.message || 'Unable to load live rankings right now.');
    } finally {
      if (isMountedRef.current && !isSilent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    loadRankings(false);

    // 1. Live Socket.IO real-time updates
    const socket = getSocket();
    const handleSocketUpdate = () => {
      loadRankings(true);
    };

    if (socket) {
      socket.on('ranking:updated', handleSocketUpdate);
    }

    // 2. Local browser events (e.g. immediately after placing a credit order)
    const handleLocalUpdate = () => loadRankings(true);
    window.addEventListener('mws_rankings_updated', handleLocalUpdate);
    window.addEventListener('mws_notifications_refresh', handleLocalUpdate);

    // 3. Re-sync when tab regains focus + lightweight periodic sync
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadRankings(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    const intervalId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadRankings(true);
      }
    }, 20000);

    return () => {
      isMountedRef.current = false;
      if (socket) {
        socket.off('ranking:updated', handleSocketUpdate);
      }
      window.removeEventListener('mws_rankings_updated', handleLocalUpdate);
      window.removeEventListener('mws_notifications_refresh', handleLocalUpdate);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearInterval(intervalId);
    };
  }, [loadRankings]);

  const { topThree, myRanking, stats, lastUpdated } = data;

  const formattedTime = lastUpdated
    ? new Date(lastUpdated).toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      })
    : 'Live';

  const podiumConfig = [
    {
      rank: 1,
      title: '1st Place • Gold Buyer',
      bg: 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)',
      border: '#f59e0b',
      badgeBg: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
      amountColor: '#b45309',
      icon: Crown
    },
    {
      rank: 2,
      title: '2nd Place • Silver Buyer',
      bg: 'linear-gradient(135deg, #f8fafc 0%, #e2e8f0 100%)',
      border: '#94a3b8',
      badgeBg: 'linear-gradient(135deg, #64748b 0%, #475569 100%)',
      amountColor: '#334155',
      icon: Medal
    },
    {
      rank: 3,
      title: '3rd Place • Bronze Buyer',
      bg: 'linear-gradient(135deg, #fff7ed 0%, #ffedd5 100%)',
      border: '#ea580c',
      badgeBg: 'linear-gradient(135deg, #ea580c 0%, #c2410c 100%)',
      amountColor: '#9a3412',
      icon: Award
    }
  ];

  return (
    <section style={{ maxWidth: '1040px', margin: '22px auto 80px', padding: '0 14px' }}>
      {/* Live Header Banner */}
      <div
        style={{
          background: 'linear-gradient(135deg, #0f172a 0%, #1e3a8a 60%, #0284c7 100%)',
          borderRadius: '20px',
          padding: '22px 24px',
          color: '#ffffff',
          boxShadow: '0 10px 30px rgba(2, 132, 199, 0.22)',
          marginBottom: '20px',
          position: 'relative',
          overflow: 'hidden'
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            flexWrap: 'wrap',
            gap: '14px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div
              style={{
                width: '50px',
                height: '50px',
                borderRadius: '14px',
                background: 'rgba(245, 158, 11, 0.22)',
                border: '1.5px solid rgba(251, 191, 36, 0.5)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fbbf24',
                flexShrink: 0
              }}
            >
              <Trophy size={26} />
            </div>
            <div>
              <h2
                style={{
                  margin: 0,
                  fontSize: 'clamp(1.25rem, 3.5vw, 1.7rem)',
                  fontWeight: 900,
                  letterSpacing: '-0.02em',
                  color: '#ffffff'
                }}
              >
                Top Buyers &amp; My Ranking
              </h2>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.84rem', color: '#cbd5e1' }}>
                Live retailer leaderboard ranked by verified completed purchase volume
              </p>
            </div>
          </div>

          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '6px 12px',
              borderRadius: '999px',
              background: pulseLive ? 'rgba(16, 185, 129, 0.32)' : 'rgba(15, 23, 42, 0.45)',
              border: '1px solid rgba(52, 211, 153, 0.5)',
              fontSize: '0.75rem',
              fontWeight: 800,
              color: '#a7f3d0',
              transition: 'background 0.3s ease'
            }}
          >
            <Radio size={14} color="#34d399" />
            <span>LIVE SYNC • {formattedTime}</span>
          </div>
        </div>
      </div>

      {error && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '12px',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#b91c1c',
            fontSize: '0.86rem',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '18px'
          }}
        >
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div
          style={{
            background: '#ffffff',
            borderRadius: '18px',
            padding: '60px 20px',
            textAlign: 'center',
            border: '1px solid #e2e8f0'
          }}
        >
          <div className="spinner" style={{ margin: '0 auto 12px auto' }} />
          <div style={{ fontSize: '0.9rem', color: '#64748b', fontWeight: 600 }}>
            Calculating live Top Buyer rankings...
          </div>
        </div>
      ) : (
        <>
          {/* SECTION 1: MY RANKING CARD */}
          <div
            style={{
              background: '#ffffff',
              borderRadius: '18px',
              border: myRanking.isInTop3 ? '2px solid #f59e0b' : '1.5px solid #bae6fd',
              boxShadow: '0 6px 20px rgba(2, 132, 199, 0.08)',
              padding: '20px',
              marginBottom: '22px'
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '10px',
                marginBottom: '14px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <TrendingUp size={20} color="#0284c7" />
                <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800, color: '#0f172a' }}>
                  My Current Ranking
                </h3>
              </div>

              {myRanking.isInTop3 ? (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '4px 12px',
                    borderRadius: '999px',
                    background: 'linear-gradient(135deg, #fef3c7 0%, #fde68a 100%)',
                    border: '1px solid #f59e0b',
                    color: '#92400e',
                    fontSize: '0.76rem',
                    fontWeight: 800
                  }}
                >
                  <Sparkles size={13} />
                  Top 3 Leader
                </span>
              ) : (
                <span style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>
                  Out of {stats.rankedRetailersCount} active ranked buyer{stats.rankedRetailersCount === 1 ? '' : 's'}
                </span>
              )}
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                gap: '12px'
              }}
            >
              {/* Current Rank Box */}
              <div
                style={{
                  background: myRanking.rank ? 'linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%)' : '#f8fafc',
                  border: myRanking.rank ? '1.5px solid #93c5fd' : '1px solid #e2e8f0',
                  borderRadius: '14px',
                  padding: '14px 16px'
                }}
              >
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>
                  Current Rank
                </div>
                <div
                  style={{
                    fontSize: '1.75rem',
                    fontWeight: 900,
                    color: myRanking.rank ? '#1d4ed8' : '#64748b',
                    marginTop: '4px',
                    lineHeight: 1.1
                  }}
                >
                  {myRanking.rank ? `#${myRanking.rank}` : 'Unranked'}
                </div>
                <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '4px' }}>
                  {myRanking.rank ? 'Verified standing' : 'Complete 1st verified order'}
                </div>
              </div>

              {/* Retailer ID Box */}
              <div
                style={{
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '14px',
                  padding: '14px 16px'
                }}
              >
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>
                  My Retailer ID
                </div>
                <div
                  style={{
                    fontSize: '1.35rem',
                    fontWeight: 900,
                    fontFamily: 'monospace',
                    color: '#0f172a',
                    marginTop: '6px',
                    letterSpacing: '0.03em'
                  }}
                >
                  {myRanking.retailerId || '—'}
                </div>
                <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '4px' }}>
                  Privacy-protected identifier
                </div>
              </div>

              {/* Total Purchased Amount Box */}
              <div
                style={{
                  background: 'linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%)',
                  border: '1.5px solid #6ee7b7',
                  borderRadius: '14px',
                  padding: '14px 16px'
                }}
              >
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#065f46', textTransform: 'uppercase' }}>
                  My Total Verified Purchases
                </div>
                <div
                  style={{
                    fontSize: '1.55rem',
                    fontWeight: 900,
                    color: '#047857',
                    marginTop: '4px',
                    lineHeight: 1.1
                  }}
                >
                  ₹{formatInr(myRanking.totalPurchaseAmount)}
                </div>
                <div style={{ fontSize: '0.72rem', color: '#065f46', marginTop: '4px' }}>
                  Includes credit, UPI &amp; delivered COD
                </div>
              </div>
            </div>

            {!myRanking.isInTop3 && myRanking.amountToTop3 > 0 && (
              <div
                style={{
                  marginTop: '14px',
                  padding: '10px 14px',
                  borderRadius: '12px',
                  background: '#fffbeb',
                  border: '1px solid #fde68a',
                  color: '#92400e',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}
              >
                <Trophy size={16} color="#d97706" style={{ flexShrink: 0 }} />
                <span>
                  {myRanking.totalPurchaseAmount > 0
                    ? `Complete ₹${formatInr(myRanking.amountToTop3)} more in verified purchases to enter the Top 3 Leaderboard!`
                    : 'Place and complete a verified purchase to join the MWS Eagle Top Buyers ranking!'}
                </span>
              </div>
            )}
          </div>

          {/* SECTION 2: TOP 3 LEADERBOARD (ANONYMIZED: RETAILER ID & TOTAL ONLY) */}
          <div
            style={{
              background: '#ffffff',
              borderRadius: '18px',
              border: '1.5px solid #e2e8f0',
              boxShadow: '0 4px 16px rgba(15, 23, 42, 0.05)',
              padding: '20px',
              marginBottom: '20px'
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '8px',
                marginBottom: '16px'
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Crown size={20} color="#f59e0b" />
                  Top 3 Retailers Leaderboard
                </h3>
                <p style={{ margin: '3px 0 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                  Only anonymized Retailer IDs and total verified purchases are shown to protect partner privacy.
                </p>
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
                gap: '14px'
              }}
            >
              {podiumConfig.map((cfg) => {
                const entry = topThree.find((t) => Number(t.rank) === cfg.rank);
                const IconComp = cfg.icon;

                return (
                  <div
                    key={cfg.rank}
                    style={{
                      background: entry ? cfg.bg : '#f8fafc',
                      border: `2px solid ${entry ? cfg.border : '#e2e8f0'}`,
                      borderRadius: '16px',
                      padding: '18px',
                      position: 'relative',
                      boxShadow: entry ? '0 6px 18px rgba(15, 23, 42, 0.06)' : 'none',
                      transition: 'transform 0.2s ease'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div
                          style={{
                            width: '40px',
                            height: '40px',
                            borderRadius: '12px',
                            background: entry ? cfg.badgeBg : '#cbd5e1',
                            color: '#ffffff',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxShadow: '0 3px 10px rgba(0,0,0,0.12)'
                          }}
                        >
                          <IconComp size={20} />
                        </div>
                        <div>
                          <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>
                            Rank #{cfg.rank}
                          </div>
                          <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0f172a' }}>
                            {cfg.rank === 1 ? '1st Top Buyer' : cfg.rank === 2 ? '2nd Top Buyer' : '3rd Top Buyer'}
                          </div>
                        </div>
                      </div>

                      {entry?.isCurrentUser && (
                        <span
                          style={{
                            padding: '3px 9px',
                            borderRadius: '999px',
                            background: '#0284c7',
                            color: '#ffffff',
                            fontSize: '0.68rem',
                            fontWeight: 900,
                            letterSpacing: '0.04em'
                          }}
                        >
                          YOU
                        </span>
                      )}
                    </div>

                    {entry ? (
                      <>
                        <div
                          style={{
                            background: 'rgba(255,255,255,0.82)',
                            borderRadius: '10px',
                            padding: '10px 12px',
                            border: '1px solid rgba(15, 23, 42, 0.08)',
                            marginBottom: '10px'
                          }}
                        >
                          <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
                            Retailer ID
                          </div>
                          <div
                            style={{
                              fontSize: '1.12rem',
                              fontWeight: 900,
                              fontFamily: 'monospace',
                              color: '#0f172a',
                              marginTop: '2px'
                            }}
                          >
                            {entry.retailerId}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
                            Total Purchased Amount
                          </div>
                          <div
                            style={{
                              fontSize: '1.45rem',
                              fontWeight: 900,
                              color: cfg.amountColor,
                              marginTop: '2px'
                            }}
                          >
                            ₹{formatInr(entry.totalPurchaseAmount)}
                          </div>
                        </div>
                      </>
                    ) : (
                      <div style={{ padding: '18px 8px', textAlign: 'center', color: '#94a3b8' }}>
                        <div style={{ fontSize: '0.86rem', fontWeight: 700 }}>Position Available</div>
                        <div style={{ fontSize: '0.75rem', marginTop: '3px' }}>No qualifying buyer yet</div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* SECTION 3: TRANSPARENCY & CALCULATION RULES */}
          <div
            style={{
              background: '#f8fafc',
              borderRadius: '14px',
              border: '1px solid #e2e8f0',
              padding: '14px 18px',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '12px'
            }}
          >
            <ShieldCheck size={20} color="#059669" style={{ flexShrink: 0, marginTop: '2px' }} />
            <div style={{ fontSize: '0.8rem', color: '#475569', lineHeight: 1.5 }}>
              <strong style={{ color: '#0f172a', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '2px' }}>
                <CheckCircle2 size={14} color="#059669" />
                Verified Purchase &amp; Privacy Guarantee
              </strong>
              Rankings are calculated directly on our secure server using verified completed orders only (verified online/UPI payments, completed credit orders, and delivered COD orders). Pending verification, rejected, failed, cancelled, and refunded transactions are automatically excluded, and credit repayments are never double-counted.
            </div>
          </div>
        </>
      )}
    </section>
  );
};

export default RetailerTopBuyers;
