import React, { useState, useEffect } from 'react';
import { Check } from 'lucide-react';
import api from '../../services/api';

/**
 * CreditBalanceSection
 * 
 * Displays the 3-indicator Credit Balance UI section for Distributor and Retailer profiles:
 * 1. Available Credit (Left, Green card with solid green wallet icon)
 * 2. Due Amount (Right, Red card with solid red warning icon)
 * 3. Total Credit (Bottom, Blue full-width pill with white check circle icon)
 * 
 * Dynamically fetches and listens to real-time credit updates.
 */
export const CreditBalanceSection = ({
  creditData = null,
  onCreditClick = null,
  style = {}
}) => {
  const [credit, setCredit] = useState(creditData);
  const [loading, setLoading] = useState(!creditData);

  const fetchCredit = async () => {
    try {
      const res = await api.credits.getMyCredit();
      if (res && res.success && res.credit) {
        setCredit(res.credit);
      }
    } catch (err) {
      console.warn('Failed to fetch credit balance:', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (creditData) {
      setCredit(creditData);
      setLoading(false);
    } else {
      fetchCredit();
    }
  }, [creditData]);

  // Synchronize on real-time balance updates, orders, or admin adjustments
  useEffect(() => {
    const handleRefresh = () => fetchCredit();
    const handleStorage = (e) => {
      if (e.key === 'mws_credit_last_update' || e.key === 'mws_notifications_refresh') {
        fetchCredit();
      }
    };

    window.addEventListener('mws_notifications_refresh', handleRefresh);
    window.addEventListener('mws_credit_updated', handleRefresh);
    window.addEventListener('storage', handleStorage);

    return () => {
      window.removeEventListener('mws_notifications_refresh', handleRefresh);
      window.removeEventListener('mws_credit_updated', handleRefresh);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const available = Number(credit?.availableCredit ?? 0);
  const due = Number(credit?.totalPayable ?? credit?.outstandingBalance ?? 0);
  const total = Number(credit?.totalCredit ?? 0);

  const formatRupees = (val) => {
    return Number(val || 0).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  };

  return (
    <div
      className="credit-balance-section"
      style={{
        marginTop: '12px',
        width: '100%',
        boxSizing: 'border-box',
        ...style
      }}
    >
      {/* 2 Side-by-Side Cards: Available Credit (Green, Left) & Due Amount (Red, Right) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: '8px'
        }}
      >
        {/* Card 1: Available Credit (Green, Left) */}
        <div
          onClick={(e) => {
            if (onCreditClick) {
              e.stopPropagation();
              onCreditClick('available');
            }
          }}
          title={onCreditClick ? 'Click to view credit ledger' : undefined}
          style={{
            background: '#ffffff',
            border: '1.5px solid #22c55e',
            borderRadius: '14px',
            padding: '8px 10px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            cursor: onCreditClick ? 'pointer' : 'default',
            boxShadow: '0 2px 8px rgba(34, 197, 94, 0.08)',
            transition: 'transform 0.15s ease, box-shadow 0.15s ease',
            userSelect: 'none',
            minWidth: 0
          }}
          onMouseEnter={(e) => {
            if (onCreditClick) {
              e.currentTarget.style.transform = 'translateY(-2px)';
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(34, 197, 94, 0.18)';
            }
          }}
          onMouseLeave={(e) => {
            if (onCreditClick) {
              e.currentTarget.style.transform = 'translateY(0)';
              e.currentTarget.style.boxShadow = '0 2px 8px rgba(34, 197, 94, 0.08)';
            }
          }}
        >
          {/* Solid Green Wallet Icon (Exact Reference Screenshot Design) */}
          <svg
            width="32"
            height="28"
            viewBox="0 0 40 34"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            style={{ flexShrink: 0 }}
          >
            <rect x="1" y="2" width="38" height="30" rx="8" fill="#16a34a" />
            <path
              d="M1 10C1 5.58172 4.58172 2 9 2H31C35.4183 2 39 5.58172 39 10V11H1V10Z"
              fill="#15803d"
            />
            <rect x="23" y="12" width="16" height="12" rx="4" fill="#15803d" />
            <circle cx="28" cy="18" r="2.5" fill="#ffffff" />
          </svg>

          <div style={{ minWidth: 0, flex: 1, overflow: 'hidden' }}>
            <div
              style={{
                color: '#16a34a',
                fontSize: 'clamp(0.72rem, 2vw, 0.88rem)',
                fontWeight: 800,
                lineHeight: 1.15,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis'
              }}
            >
              Available Credit
            </div>
            <div
              style={{
                color: '#15803d',
                fontSize: 'clamp(0.85rem, 2.7vw, 1.15rem)',
                fontWeight: 900,
                letterSpacing: '-0.01em',
                lineHeight: 1.25,
                marginTop: '1px',
                whiteSpace: 'nowrap',
                overflow: 'visible'
              }}
            >
              ₹{formatRupees(available)}
            </div>
          </div>
        </div>

        {/* Card 2: Due Amount (Red, Right) */}
        <div
          onClick={(e) => {
            if (onCreditClick) {
              e.stopPropagation();
              onCreditClick('due');
            }
          }}
          title={onCreditClick ? 'Click to view credit ledger' : undefined}
          style={{
            background: '#ffffff',
            border: '1.5px solid #ef4444',
            borderRadius: '14px',
            padding: '8px 10px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            cursor: onCreditClick ? 'pointer' : 'default',
            boxShadow: '0 2px 8px rgba(239, 68, 68, 0.08)',
            transition: 'transform 0.15s ease, box-shadow 0.15s ease',
            userSelect: 'none',
            minWidth: 0
          }}
          onMouseEnter={(e) => {
            if (onCreditClick) {
              e.currentTarget.style.transform = 'translateY(-2px)';
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(239, 68, 68, 0.18)';
            }
          }}
          onMouseLeave={(e) => {
            if (onCreditClick) {
              e.currentTarget.style.transform = 'translateY(0)';
              e.currentTarget.style.boxShadow = '0 2px 8px rgba(239, 68, 68, 0.08)';
            }
          }}
        >
          {/* Solid Red Warning Triangle Icon (Exact Reference Screenshot Design) */}
          <svg
            width="30"
            height="28"
            viewBox="0 0 38 34"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            style={{ flexShrink: 0 }}
          >
            <path
              d="M16.3923 2.5C17.547 0.5 20.453 0.5 21.6077 2.5L36.3253 28C37.48 30 36.027 32.5 33.7176 32.5H4.2824C1.97299 32.5 0.52002 30 1.67472 28L16.3923 2.5Z"
              fill="#dc2626"
            />
            <rect x="17.2" y="10" width="3.6" height="11" rx="1.8" fill="#ffffff" />
            <circle cx="19" cy="26" r="2" fill="#ffffff" />
          </svg>

          <div style={{ minWidth: 0, flex: 1, overflow: 'hidden' }}>
            <div
              style={{
                color: '#dc2626',
                fontSize: 'clamp(0.72rem, 2vw, 0.88rem)',
                fontWeight: 800,
                lineHeight: 1.15,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis'
              }}
            >
              Due
            </div>
            <div
              style={{
                color: '#dc2626',
                fontSize: 'clamp(0.85rem, 2.7vw, 1.15rem)',
                fontWeight: 900,
                letterSpacing: '-0.01em',
                lineHeight: 1.25,
                marginTop: '1px',
                whiteSpace: 'nowrap',
                overflow: 'visible'
              }}
            >
              ₹{formatRupees(due)}
            </div>
          </div>
        </div>
      </div>

      {/* Card 3: Total Credit (Blue, Full Width Pill Below Both Cards) */}
      <div
        onClick={(e) => {
          if (onCreditClick) {
            e.stopPropagation();
            onCreditClick('total');
          }
        }}
        title={onCreditClick ? 'Click to view credit ledger' : undefined}
        style={{
          marginTop: '8px',
          background: 'linear-gradient(135deg, #0284c7 0%, #0066ff 100%)',
          borderRadius: '9999px',
          padding: '8px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px',
          cursor: onCreditClick ? 'pointer' : 'default',
          boxShadow: '0 3px 12px rgba(2, 132, 199, 0.28)',
          transition: 'transform 0.15s ease, box-shadow 0.15s ease',
          userSelect: 'none'
        }}
        onMouseEnter={(e) => {
          if (onCreditClick) {
            e.currentTarget.style.transform = 'translateY(-1.5px)';
            e.currentTarget.style.boxShadow = '0 5px 16px rgba(2, 132, 199, 0.38)';
          }
        }}
        onMouseLeave={(e) => {
          if (onCreditClick) {
            e.currentTarget.style.transform = 'translateY(0)';
            e.currentTarget.style.boxShadow = '0 3px 12px rgba(2, 132, 199, 0.28)';
          }
        }}
      >
        {/* White Circular Disc with Blue Checkmark */}
        <div
          style={{
            width: '20px',
            height: '20px',
            borderRadius: '50%',
            background: '#ffffff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            boxShadow: '0 1px 4px rgba(0,0,0,0.15)'
          }}
        >
          <Check size={13} color="#0066ff" strokeWidth={3.5} />
        </div>

        <span
          style={{
            color: '#ffffff',
            fontSize: 'clamp(0.88rem, 2.6vw, 1.08rem)',
            fontWeight: 800,
            letterSpacing: '0.01em',
            whiteSpace: 'nowrap'
          }}
        >
          Total Credit : ₹{formatRupees(total)}
        </span>
      </div>
    </div>
  );
};

export default CreditBalanceSection;
