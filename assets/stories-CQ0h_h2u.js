import{n as e}from"./rolldown-runtime-DkW27tQK.js";import{t}from"./jsx-runtime-DeHZSEgm.js";import{i as n}from"./iframe-CFvsdFJJ.js";import{n as r,t as i}from"./hub-alert-Dip-37fE.js";import{n as a,t as o}from"./github-app-setup-header-DkqZyJv9.js";import{n as s,t as c}from"./github-app-setup-page-Bvbsh-Iv.js";import{n as l,t as u}from"./keep-forms-local-COVZF7UG.js";function d({data:e}){let t=e.providerActions;return(0,p.jsxs)(c,{children:[(0,p.jsx)(o,{data:e}),e.alert?(0,p.jsx)(i,{title:e.alert,variant:`warning`}):null,(0,p.jsxs)(`form`,{action:t?void 0:e.submitPath,method:`post`,className:`administrator-enrollment__form`,children:[(0,p.jsxs)(f.FormControl,{required:!0,children:[(0,p.jsx)(f.FormControl.Label,{children:e.secretLabel}),(0,p.jsx)(f.TextInput,{name:`bootstrap_secret`,type:`password`,autoComplete:`current-password`,fullWidth:!0})]}),t?t.map(t=>(0,p.jsx)(f.Button,{type:`submit`,variant:`primary`,block:!0,disabled:e.canContinue===!1,formAction:t.path,children:t.label},t.provider)):(0,p.jsx)(f.Button,{type:`submit`,variant:`primary`,disabled:e.canContinue===!1,block:!0,children:e.submitLabel})]})]})}var f,p;function m(){return(m=e((()=>{f=n(),r(),a(),s(),p=t(),d.__docgenInfo={description:`Requires the deployment bootstrap secret before starting a provider identity check.`,methods:[],displayName:`HubAdminEnrollmentPage`,props:{data:{required:!0,tsType:{name:`intersection`,raw:`HubAdminEnrollmentPageBaseData &
(
  | {
      providerActions: Array<{
        label: string
        path: string
        provider: "github" | "entra"
      }>
      submitLabel?: never
      submitPath?: never
    }
  | {
      providerActions?: never
      submitLabel: string
      submitPath: string
    }
)`,elements:[{name:`HubAdminEnrollmentPageBaseData`},{name:`unknown`}]},description:``}}}})))()}var h,g,_,v,y;function b(){return(b=e((()=>{u(),m(),h={title:`Hub/Pages/Security/Administrator enrollment`,component:d,decorators:[l],parameters:{layout:`fullscreen`},args:{data:{alert:null,productName:`Replica Hub`,pageTitle:`Enroll a Hub administrator`,heading:`Enroll a Hub administrator`,description:`Enter the deployment's bootstrap secret, then verify your identity. This grants deployment administration, not access to private repositories.`,providerActions:[{label:`Verify with GitHub`,path:`/api/auth/github/admin-enrollment/start`,provider:`github`}],secretLabel:`Bootstrap secret`}}},g={},_={args:{data:{...h.args.data,providerActions:[{label:`Verify with Microsoft Entra`,path:`/api/auth/entra/admin-enrollment/start`,provider:`entra`}]}}},v={args:{data:{...h.args.data,providerActions:[...h.args.data.providerActions,{label:`Verify with Microsoft Entra`,path:`/api/auth/entra/admin-enrollment/start`,provider:`entra`}]}}},y={args:{data:{...h.args.data,alert:`Administrator enrollment was denied. Check the bootstrap secret and try again.`}}}})))()}b();export{g as Enrollment,v as GitHubAndMicrosoftEntra,y as InvalidSecret,_ as MicrosoftEntra,h as default};